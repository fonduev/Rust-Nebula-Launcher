#![windows_subsystem = "windows"]

mod core;

use crate::core::{
    build_http_client, copy_for_lang, detect_is_spanish, download_installer, fetch_latest_release,
    find_installed_launcher_exe, launch_detached, open_url_in_browser, run_silent_nsis,
    verify_minisign_signature, DOWNLOAD_PAGE_URL, EMBEDDED_PUBKEY_B64,
};
use std::ffi::OsStr;
use std::fs;
use std::os::windows::ffi::OsStrExt;
use std::ptr::{null, null_mut};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::thread;
use std::time::{Duration, Instant};
use windows_sys::Win32::Foundation::{COLORREF, HWND, LPARAM, LRESULT, POINT, RECT, WPARAM};
use windows_sys::Win32::Graphics::Dwm::DwmSetWindowAttribute;
use windows_sys::Win32::Graphics::Gdi::{
    BeginPaint, BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject,
    EndPaint, GetDC, GetDeviceCaps, InvalidateRect, ReleaseDC, SelectObject, LOGPIXELSX,
    PAINTSTRUCT, SRCCOPY,
};
use windows_sys::Win32::Graphics::GdiPlus::{
    GdipAddPathArc, GdipAddPathPolygon, GdipClosePathFigure, GdipCreateFont,
    GdipCreateFontFamilyFromName, GdipCreateFromHDC, GdipCreateLineBrushFromRect, GdipCreatePath,
    GdipCreatePathGradientFromPath, GdipCreatePen1, GdipCreateSolidFill, GdipCreateStringFormat,
    GdipDeleteBrush, GdipDeleteFont, GdipDeleteFontFamily, GdipDeleteGraphics, GdipDeletePath,
    GdipDeletePen, GdipDeleteStringFormat, GdipDrawLine, GdipDrawPath, GdipDrawString,
    GdipFillPath, GdipMeasureString, GdipSetPathGradientCenterColor,
    GdipSetPathGradientSurroundColorsWithCount, GdipSetSmoothingMode,
    GdipSetStringFormatAlign, GdipSetStringFormatLineAlign, GdipSetTextRenderingHint,
    GdiplusShutdown, GdiplusStartup, GdiplusStartupInput, GpBrush, GpFont, GpFontFamily,
    GpGraphics, GpLineGradient, GpPath, GpPathGradient, GpPen, GpSolidFill, GpStringFormat,
    PointF, RectF, SmoothingModeAntiAlias, TextRenderingHintClearTypeGridFit, UnitPixel,
};
use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{TrackMouseEvent, TME_LEAVE, TRACKMOUSEEVENT};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DispatchMessageW, GetClientRect,
    GetMessageW, GetSystemMetrics, LoadCursorW, LoadIconW, PostMessageW, PostQuitMessage,
    RegisterClassW, SetCursor, SetTimer, ShowWindow, TranslateMessage, CREATESTRUCTW,
    HTCAPTION, HTCLIENT, IDC_ARROW, IDC_HAND, MSG, SM_CXSCREEN, SM_CYSCREEN, SW_SHOW,
    WM_CLOSE, WM_CREATE, WM_DESTROY, WM_ERASEBKGND, WM_LBUTTONDOWN, WM_MOUSEMOVE, WM_NCHITTEST,
    WM_PAINT, WM_SETCURSOR, WM_TIMER, WNDCLASSW, WS_EX_APPWINDOW, WS_POPUP,
};

const WM_APP_QUIT: u32 = 0x8001;
const WM_APP_REFRESH: u32 = 0x8002;
const TIMER_ANIM: usize = 1;
const BASE_W: f32 = 420.0;
const BASE_H: f32 = 300.0;

#[derive(Clone, Debug)]
struct UiState {
    version: String,
    status: String,
    target_percent: f32,
    display_percent: f32,
    indeterminate: bool,
    can_close: bool,
    error: Option<String>,
    is_spanish: bool,
    preview_mode: bool,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum HitArea {
    None,
    Close,
    Retry,
    OpenDownload,
}

struct AppCtx {
    state: Arc<Mutex<UiState>>,
    installing: Arc<AtomicBool>,
    start_instant: Instant,
    hover: HitArea,
    tracking_mouse: bool,
    scale: f32,
    close_rect: RectF,
    retry_rect: RectF,
    open_rect: RectF,
    hwnd_raw: isize,
}

static APP_CTX: OnceLock<Mutex<AppCtx>> = OnceLock::new();

fn to_wide(s: &str) -> Vec<u16> {
    OsStr::new(s).encode_wide().chain(Some(0)).collect()
}

const fn argb(a: u8, r: u8, g: u8, b: u8) -> u32 {
    ((a as u32) << 24) | ((r as u32) << 16) | ((g as u32) << 8) | (b as u32)
}

fn point_in_rect(x: f32, y: f32, r: RectF) -> bool {
    x >= r.X && x <= r.X + r.Width && y >= r.Y && y <= r.Y + r.Height
}

fn make_round_rect(x: f32, y: f32, w: f32, h: f32, radius: f32) -> *mut GpPath {
    let mut path: *mut GpPath = null_mut();
    let r = radius.min(w * 0.5).min(h * 0.5).max(0.0);
    let d = r * 2.0;
    unsafe {
        GdipCreatePath(0, &mut path);
        if r <= 0.1 {
            let pts = [
                PointF { X: x, Y: y },
                PointF { X: x + w, Y: y },
                PointF { X: x + w, Y: y + h },
                PointF { X: x, Y: y + h },
            ];
            GdipAddPathPolygon(path, pts.as_ptr(), 4);
        } else {
            GdipAddPathArc(path, x, y, d, d, 180.0, 90.0);
            GdipAddPathArc(path, x + w - d, y, d, d, 270.0, 90.0);
            GdipAddPathArc(path, x + w - d, y + h - d, d, d, 0.0, 90.0);
            GdipAddPathArc(path, x, y + h - d, d, d, 90.0, 90.0);
        }
        GdipClosePathFigure(path);
    }
    path
}

fn make_ellipse_path(cx: f32, cy: f32, rx: f32, ry: f32) -> *mut GpPath {
    let mut path: *mut GpPath = null_mut();
    unsafe {
        GdipCreatePath(0, &mut path);
        GdipAddPathArc(path, cx - rx, cy - ry, rx * 2.0, ry * 2.0, 0.0, 360.0);
        GdipClosePathFigure(path);
    }
    path
}

fn make_star_path(cx: f32, cy: f32, outer: f32, inner: f32) -> *mut GpPath {
    let mut path: *mut GpPath = null_mut();
    let pts = [
        PointF { X: cx, Y: cy - outer },
        PointF { X: cx + inner, Y: cy - inner },
        PointF { X: cx + outer, Y: cy },
        PointF { X: cx + inner, Y: cy + inner },
        PointF { X: cx, Y: cy + outer },
        PointF { X: cx - inner, Y: cy + inner },
        PointF { X: cx - outer, Y: cy },
        PointF { X: cx - inner, Y: cy - inner },
    ];
    unsafe {
        GdipCreatePath(0, &mut path);
        GdipAddPathPolygon(path, pts.as_ptr(), pts.len() as i32);
        GdipClosePathFigure(path);
    }
    path
}

fn fill_solid(g: *mut GpGraphics, path: *mut GpPath, color: u32) {
    let mut brush: *mut GpSolidFill = null_mut();
    unsafe {
        GdipCreateSolidFill(color, &mut brush);
        GdipFillPath(g, brush as *mut GpBrush, path);
        GdipDeleteBrush(brush as *mut GpBrush);
    }
}

fn stroke_path(g: *mut GpGraphics, path: *mut GpPath, color: u32, width: f32) {
    let mut pen: *mut GpPen = null_mut();
    unsafe {
        GdipCreatePen1(color, width, UnitPixel, &mut pen);
        GdipDrawPath(g, pen, path);
        GdipDeletePen(pen);
    }
}

fn draw_radial_glow(g: *mut GpGraphics, cx: f32, cy: f32, rx: f32, ry: f32, center_color: u32) {
    let path = make_ellipse_path(cx, cy, rx, ry);
    let mut pgb: *mut GpPathGradient = null_mut();
    unsafe {
        GdipCreatePathGradientFromPath(path, &mut pgb);
        GdipSetPathGradientCenterColor(pgb, center_color);
        let surround = [argb(0, 139, 116, 255)];
        let mut count = 1i32;
        GdipSetPathGradientSurroundColorsWithCount(pgb, surround.as_ptr(), &mut count);
        GdipFillPath(g, pgb as *mut GpBrush, path);
        GdipDeleteBrush(pgb as *mut GpBrush);
        GdipDeletePath(path);
    }
}

fn make_font(family_name: &str, size_px: f32, style: i32) -> (*mut GpFontFamily, *mut GpFont) {
    let fam_w = to_wide(family_name);
    let mut fam: *mut GpFontFamily = null_mut();
    let mut font: *mut GpFont = null_mut();
    unsafe {
        if GdipCreateFontFamilyFromName(fam_w.as_ptr(), null_mut(), &mut fam) != 0 || fam.is_null() {
            let fallback = to_wide("Segoe UI");
            GdipCreateFontFamilyFromName(fallback.as_ptr(), null_mut(), &mut fam);
        }
        GdipCreateFont(fam, size_px, style, UnitPixel, &mut font);
    }
    (fam, font)
}

fn measure_text(g: *mut GpGraphics, text: &str, font: *mut GpFont, max_w: f32) -> RectF {
    let w = to_wide(text);
    let mut fmt: *mut GpStringFormat = null_mut();
    let layout = RectF { X: 0.0, Y: 0.0, Width: max_w, Height: 200.0 };
    let mut out = RectF { X: 0.0, Y: 0.0, Width: 0.0, Height: 0.0 };
    unsafe {
        GdipCreateStringFormat(0, 0, &mut fmt);
        GdipMeasureString(g, w.as_ptr(), w.len() as i32, font, &layout, fmt, &mut out, null_mut(), null_mut());
        GdipDeleteStringFormat(fmt);
    }
    out
}

fn draw_text(
    g: *mut GpGraphics,
    text: &str,
    font: *mut GpFont,
    rect: RectF,
    color: u32,
    h_align: i32,
    v_align: i32,
) {
    let w = to_wide(text);
    let mut fmt: *mut GpStringFormat = null_mut();
    let mut brush: *mut GpSolidFill = null_mut();
    unsafe {
        GdipCreateStringFormat(0, 0, &mut fmt);
        GdipSetStringFormatAlign(fmt, h_align);
        GdipSetStringFormatLineAlign(fmt, v_align);
        GdipCreateSolidFill(color, &mut brush);
        GdipDrawString(g, w.as_ptr(), w.len() as i32, font, &rect, fmt, brush as *mut GpBrush);
        GdipDeleteBrush(brush as *mut GpBrush);
        GdipDeleteStringFormat(fmt);
    }
}

fn request_redraw(hwnd_raw: isize) {
    if hwnd_raw != 0 {
        unsafe {
            PostMessageW(hwnd_raw as HWND, WM_APP_REFRESH, 0, 0);
        }
    }
}

fn set_state(
    state: &Arc<Mutex<UiState>>,
    hwnd_raw: isize,
    version: Option<&str>,
    status: &str,
    target_percent: f32,
    indeterminate: bool,
    can_close: bool,
    error: Option<String>,
) {
    if let Ok(mut s) = state.lock() {
        if let Some(v) = version {
            s.version = v.to_string();
        }
        s.status = status.to_string();
        s.target_percent = target_percent.clamp(0.0, 100.0);
        if indeterminate {
            s.display_percent = s.target_percent;
        }
        s.indeterminate = indeterminate;
        s.can_close = can_close;
        s.error = error;
    }
    request_redraw(hwnd_raw);
}

fn spawn_worker(
    state: Arc<Mutex<UiState>>,
    installing: Arc<AtomicBool>,
    hwnd_raw: isize,
    preview_mode: bool,
    is_spanish: bool,
) {
    thread::spawn(move || {
        let copy = copy_for_lang(is_spanish);

        if preview_mode {
            installing.store(false, Ordering::SeqCst);
            set_state(&state, hwnd_raw, Some(""), copy.checking, 0.0, true, true, None);
            thread::sleep(Duration::from_millis(1500));

            let total_mb = 5.8_f64;
            for step in 0..=40 {
                let pct = (step as f32 / 40.0) * 100.0;
                let cur_mb = total_mb * (step as f64 / 40.0);
                let msg = format!(
                    "{} v0.1.2 · {:.1} / {:.1} MB",
                    copy.downloading_prefix, cur_mb, total_mb
                );
                set_state(&state, hwnd_raw, Some("0.1.2"), &msg, pct, false, true, None);
                thread::sleep(Duration::from_millis(85));
            }

            set_state(&state, hwnd_raw, Some("0.1.2"), copy.verifying, 100.0, true, true, None);
            thread::sleep(Duration::from_millis(1600));

            set_state(&state, hwnd_raw, Some("0.1.2"), copy.installing, 100.0, true, false, None);
            thread::sleep(Duration::from_millis(1600));

            set_state(&state, hwnd_raw, Some("0.1.2"), copy.launching, 100.0, false, true, None);
            return;
        }

        installing.store(false, Ordering::SeqCst);
        set_state(&state, hwnd_raw, Some(""), copy.checking, 0.0, true, true, None);

        let client = match build_http_client() {
            Ok(c) => c,
            Err(e) => {
                set_state(
                    &state,
                    hwnd_raw,
                    None,
                    "",
                    0.0,
                    false,
                    true,
                    Some(format!("{} ({e})", copy.err_manifest)),
                );
                return;
            }
        };

        let release = match fetch_latest_release(&client) {
            Ok(r) => r,
            Err(e) => {
                set_state(
                    &state,
                    hwnd_raw,
                    None,
                    "",
                    0.0,
                    false,
                    true,
                    Some(format!("{} ({e})", copy.err_manifest)),
                );
                return;
            }
        };

        let ver = release.version.clone();
        let (temp_path, bytes) = match download_installer(&client, &release, |downloaded, total| {
            if total > 0 {
                let pct = (downloaded as f32 / total as f32) * 100.0;
                let msg = format!(
                    "{} v{} · {:.1} / {:.1} MB",
                    copy.downloading_prefix,
                    ver,
                    downloaded as f64 / (1024.0 * 1024.0),
                    total as f64 / (1024.0 * 1024.0),
                );
                set_state(&state, hwnd_raw, Some(&ver), &msg, pct, false, true, None);
            } else {
                let msg = format!(
                    "{} v{} · {:.1} MB",
                    copy.downloading_prefix,
                    ver,
                    downloaded as f64 / (1024.0 * 1024.0),
                );
                set_state(&state, hwnd_raw, Some(&ver), &msg, 0.0, true, true, None);
            }
        }) {
            Ok(res) => res,
            Err(e) => {
                set_state(
                    &state,
                    hwnd_raw,
                    Some(&ver),
                    "",
                    0.0,
                    false,
                    true,
                    Some(format!("{} ({e})", copy.err_download)),
                );
                return;
            }
        };

        set_state(&state, hwnd_raw, Some(&ver), copy.verifying, 100.0, true, true, None);
        if let Err(e) = verify_minisign_signature(&bytes, &release.signature, EMBEDDED_PUBKEY_B64) {
            let _ = fs::remove_file(&temp_path);
            set_state(
                &state,
                hwnd_raw,
                Some(&ver),
                "",
                0.0,
                false,
                true,
                Some(format!("{} ({e})", copy.err_signature)),
            );
            return;
        }
        drop(bytes);

        installing.store(true, Ordering::SeqCst);
        set_state(&state, hwnd_raw, Some(&ver), copy.installing, 100.0, true, false, None);
        if let Err(e) = run_silent_nsis(&temp_path) {
            installing.store(false, Ordering::SeqCst);
            let _ = fs::remove_file(&temp_path);
            set_state(
                &state,
                hwnd_raw,
                Some(&ver),
                "",
                0.0,
                false,
                true,
                Some(format!("{} ({e})", copy.err_install)),
            );
            return;
        }
        installing.store(false, Ordering::SeqCst);

        set_state(&state, hwnd_raw, Some(&ver), copy.launching, 100.0, false, true, None);
        let _ = fs::remove_file(&temp_path);

        if let Some(exe) = find_installed_launcher_exe() {
            if let Err(e) = launch_detached(&exe) {
                set_state(
                    &state,
                    hwnd_raw,
                    Some(&ver),
                    "",
                    0.0,
                    false,
                    true,
                    Some(format!("{} ({e})", copy.err_launch)),
                );
                return;
            }
            thread::sleep(Duration::from_millis(650));
            unsafe {
                PostMessageW(hwnd_raw as HWND, WM_APP_QUIT, 0, 0);
            }
        } else {
            set_state(
                &state,
                hwnd_raw,
                Some(&ver),
                "",
                0.0,
                false,
                true,
                Some(copy.err_launch.to_string()),
            );
        }
    });
}

fn paint_scene(hwnd: HWND) {
    let mut ps: PAINTSTRUCT = unsafe { std::mem::zeroed() };
    let hdc = unsafe { BeginPaint(hwnd, &mut ps) };
    let mut rc: RECT = unsafe { std::mem::zeroed() };
    unsafe { GetClientRect(hwnd, &mut rc) };
    let w = (rc.right - rc.left).max(1);
    let h = (rc.bottom - rc.top).max(1);

    let mem_dc = unsafe { CreateCompatibleDC(hdc) };
    let mem_bmp = unsafe { CreateCompatibleBitmap(hdc, w, h) };
    let old_bmp = unsafe { SelectObject(mem_dc, mem_bmp) };

    let (snap, elapsed, hover, scale) = {
        let ctx_cell = APP_CTX.get().unwrap();
        let ctx = ctx_cell.lock().unwrap();
        let s = ctx.state.lock().unwrap().clone();
        (s, ctx.start_instant.elapsed().as_secs_f32(), ctx.hover, ctx.scale)
    };
    let copy = copy_for_lang(snap.is_spanish);

    let fw = w as f32;
    let fh = h as f32;
    let sx = |v: f32| v * scale;

    let mut g: *mut GpGraphics = null_mut();
    unsafe {
        GdipCreateFromHDC(mem_dc, &mut g);
        GdipSetSmoothingMode(g, SmoothingModeAntiAlias);
        GdipSetTextRenderingHint(g, TextRenderingHintClearTypeGridFit);
    }

    // 1. Solid obsidian background (zero white flash) + subtle violet top aura + 1px border
    let bg_rect = make_round_rect(0.0, 0.0, fw, fh, 0.0);
    fill_solid(g, bg_rect, argb(255, 9, 10, 15));
    unsafe { GdipDeletePath(bg_rect) };

    draw_radial_glow(g, fw * 0.5, fh * 0.16, fw * 0.48, fh * 0.55, argb(38, 139, 116, 255));

    let border_path = make_round_rect(0.5, 0.5, fw - 1.0, fh - 1.0, sx(10.0));
    stroke_path(g, border_path, argb(26, 255, 255, 255), 1.0);
    unsafe { GdipDeletePath(border_path) };

    // Top subtle hairline sheen
    let mut sheen_pen: *mut GpPen = null_mut();
    unsafe {
        GdipCreatePen1(argb(20, 255, 255, 255), 1.0, UnitPixel, &mut sheen_pen);
        GdipDrawLine(g, sheen_pen, sx(20.0), 1.5, fw - sx(20.0), 1.5);
        GdipDeletePen(sheen_pen);
    }

    // 2. Close button (top right)
    let close_rect = RectF {
        X: fw - sx(38.0),
        Y: sx(10.0),
        Width: sx(28.0),
        Height: sx(28.0),
    };
    if hover == HitArea::Close && snap.can_close {
        let cr = make_round_rect(close_rect.X, close_rect.Y, close_rect.Width, close_rect.Height, sx(8.0));
        fill_solid(g, cr, argb(24, 255, 255, 255));
        unsafe { GdipDeletePath(cr) };
    }
    let x_color = if !snap.can_close {
        argb(58, 148, 156, 178)
    } else if hover == HitArea::Close {
        argb(255, 245, 246, 250)
    } else {
        argb(200, 148, 156, 178)
    };
    let cx_btn = close_rect.X + close_rect.Width * 0.5;
    let cy_btn = close_rect.Y + close_rect.Height * 0.5;
    let d_x = sx(4.5);
    let mut x_pen: *mut GpPen = null_mut();
    unsafe {
        GdipCreatePen1(x_color, sx(1.7), UnitPixel, &mut x_pen);
        GdipDrawLine(g, x_pen, cx_btn - d_x, cy_btn - d_x, cx_btn + d_x, cy_btn + d_x);
        GdipDrawLine(g, x_pen, cx_btn + d_x, cy_btn - d_x, cx_btn - d_x, cy_btn + d_x);
        GdipDeletePen(x_pen);
    }

    // 3. Breathing centered Nebula logo badge
    let logo_cy = if snap.error.is_some() { sx(64.0) } else { sx(82.0) };
    let pulse = (elapsed * 2.4).sin() * 0.5 + 0.5;
    let badge_scale = if snap.error.is_some() { 1.0 } else { 1.0 + pulse * 0.045 };
    let badge_size = sx(58.0) * badge_scale;
    let badge_x = fw * 0.5 - badge_size * 0.5;
    let badge_y = logo_cy - badge_size * 0.5;

    if snap.error.is_none() {
        let glow_alpha = (28.0 + pulse * 34.0) as u8;
        draw_radial_glow(g, fw * 0.5, logo_cy, sx(52.0) * badge_scale, sx(48.0) * badge_scale, argb(glow_alpha, 139, 116, 255));
    }

    let badge_path = make_round_rect(badge_x, badge_y, badge_size, badge_size, sx(16.0) * badge_scale);
    fill_solid(g, badge_path, argb(255, 17, 19, 27));
    let badge_border = if snap.error.is_some() {
        argb(120, 248, 113, 113)
    } else {
        argb((34.0 + pulse * 32.0) as u8, 255, 255, 255)
    };
    stroke_path(g, badge_path, badge_border, 1.0);
    unsafe { GdipDeletePath(badge_path) };

    let star_outer = sx(15.5) * badge_scale;
    let star_inner = sx(4.4) * badge_scale;
    let star = make_star_path(fw * 0.5, logo_cy, star_outer, star_inner);
    let star_color = if snap.error.is_some() {
        argb(255, 248, 113, 113)
    } else {
        argb(255, 245, 246, 250)
    };
    fill_solid(g, star, star_color);
    unsafe { GdipDeletePath(star) };

    // 4. Title + optional version pill badge
    let (title_fam, title_font) = make_font("Segoe UI", sx(18.5), 1 /* Bold */);
    let (mono_fam, mono_font) = make_font("Consolas", sx(10.5), 1);
    let (body_fam, body_font) = make_font("Segoe UI", sx(12.2), 0);
    let (btn_fam, btn_font) = make_font("Segoe UI", sx(11.8), 1);
    let (foot_fam, foot_font) = make_font("Consolas", sx(9.8), 0);

    let title_text = "Nebula Launcher";
    let title_m = measure_text(g, title_text, title_font, fw);
    let ver_label = if snap.version.is_empty() {
        String::new()
    } else {
        format!("v{}", snap.version)
    };
    let ver_m = if ver_label.is_empty() {
        RectF { X: 0.0, Y: 0.0, Width: 0.0, Height: 0.0 }
    } else {
        measure_text(g, &ver_label, mono_font, sx(100.0))
    };
    let badge_w = if ver_label.is_empty() { 0.0 } else { ver_m.Width + sx(12.0) };
    let gap = if ver_label.is_empty() { 0.0 } else { sx(7.0) };
    let row_w = title_m.Width + gap + badge_w;
    let row_x = (fw - row_w) * 0.5;
    let title_y = if snap.error.is_some() { sx(108.0) } else { sx(131.0) };

    draw_text(
        g,
        title_text,
        title_font,
        RectF { X: row_x, Y: title_y, Width: title_m.Width + sx(6.0), Height: sx(28.0) },
        argb(255, 245, 246, 250),
        0,
        1,
    );

    if !ver_label.is_empty() {
        let v_x = row_x + title_m.Width + gap;
        let v_h = sx(18.0);
        let v_y = title_y + sx(5.0);
        let vp = make_round_rect(v_x, v_y, badge_w, v_h, v_h * 0.5);
        fill_solid(g, vp, argb(38, 139, 116, 255));
        stroke_path(g, vp, argb(92, 139, 116, 255), 1.0);
        unsafe { GdipDeletePath(vp) };
        draw_text(
            g,
            &ver_label,
            mono_font,
            RectF { X: v_x, Y: v_y, Width: badge_w, Height: v_h },
            argb(255, 214, 206, 255),
            1,
            1,
        );
    }

    // 5. Progress bar + status OR clean error panel
    let mut retry_rect = RectF { X: 0.0, Y: 0.0, Width: 0.0, Height: 0.0 };
    let mut open_rect = RectF { X: 0.0, Y: 0.0, Width: 0.0, Height: 0.0 };

    if let Some(err_text) = &snap.error {
        draw_text(
            g,
            err_text,
            body_font,
            RectF { X: sx(32.0), Y: sx(144.0), Width: fw - sx(64.0), Height: sx(54.0) },
            argb(255, 252, 165, 165),
            1,
            0,
        );

        let r_m = measure_text(g, copy.retry, btn_font, sx(160.0));
        let o_m = measure_text(g, copy.open_download, btn_font, sx(220.0));
        let rw = r_m.Width + sx(28.0);
        let ow = o_m.Width + sx(28.0);
        let bh = sx(32.0);
        let bgap = sx(10.0);
        let total_bw = rw + bgap + ow;
        let bx = (fw - total_bw) * 0.5;
        let by = sx(212.0);

        retry_rect = RectF { X: bx, Y: by, Width: rw, Height: bh };
        open_rect = RectF { X: bx + rw + bgap, Y: by, Width: ow, Height: bh };

        let rp = make_round_rect(retry_rect.X, retry_rect.Y, retry_rect.Width, retry_rect.Height, sx(8.0));
        fill_solid(
            g,
            rp,
            if hover == HitArea::Retry { argb(255, 255, 255, 255) } else { argb(255, 245, 246, 250) },
        );
        unsafe { GdipDeletePath(rp) };
        draw_text(g, copy.retry, btn_font, retry_rect, argb(255, 9, 10, 15), 1, 1);

        let op = make_round_rect(open_rect.X, open_rect.Y, open_rect.Width, open_rect.Height, sx(8.0));
        fill_solid(
            g,
            op,
            if hover == HitArea::OpenDownload { argb(255, 28, 32, 46) } else { argb(255, 17, 19, 27) },
        );
        stroke_path(g, op, argb(42, 255, 255, 255), 1.0);
        unsafe { GdipDeletePath(op) };
        draw_text(g, copy.open_download, btn_font, open_rect, argb(255, 245, 246, 250), 1, 1);
    } else {
        let track_x = sx(36.0);
        let track_w = fw - sx(72.0);
        let track_y = sx(184.0);
        let track_h = sx(5.0);

        let tp = make_round_rect(track_x, track_y, track_w, track_h, track_h * 0.5);
        fill_solid(g, tp, argb(26, 255, 255, 255));
        unsafe { GdipDeletePath(tp) };

        if snap.indeterminate {
            let seg_w = track_w * 0.34;
            let cycle = (elapsed * 0.92).fract();
            let raw_x = track_x - seg_w + cycle * (track_w + seg_w);
            let draw_x = raw_x.max(track_x);
            let draw_r = (raw_x + seg_w).min(track_x + track_w);
            if draw_r > draw_x + 1.0 {
                let fp = make_round_rect(draw_x, track_y, draw_r - draw_x, track_h, track_h * 0.5);
                let grad_rect = RectF { X: draw_x, Y: track_y, Width: (draw_r - draw_x).max(1.0), Height: track_h };
                let mut lb: *mut GpLineGradient = null_mut();
                unsafe {
                    GdipCreateLineBrushFromRect(
                        &grad_rect,
                        argb(255, 109, 93, 252),
                        argb(255, 245, 246, 250),
                        0, /* Horizontal */
                        0,
                        &mut lb,
                    );
                    GdipFillPath(g, lb as *mut GpBrush, fp);
                    GdipDeleteBrush(lb as *mut GpBrush);
                    GdipDeletePath(fp);
                }
            }
        } else {
            let frac = (snap.display_percent / 100.0).clamp(0.0, 1.0);
            let fill_w = (track_w * frac).max(if frac > 0.005 { track_h } else { 0.0 });
            if fill_w > 0.5 {
                let fp = make_round_rect(track_x, track_y, fill_w, track_h, track_h * 0.5);
                let grad_rect = RectF { X: track_x, Y: track_y, Width: track_w, Height: track_h };
                let mut lb: *mut GpLineGradient = null_mut();
                unsafe {
                    GdipCreateLineBrushFromRect(
                        &grad_rect,
                        argb(255, 109, 93, 252),
                        argb(255, 245, 246, 250),
                        0,
                        0,
                        &mut lb,
                    );
                    GdipFillPath(g, lb as *mut GpBrush, fp);
                    GdipDeleteBrush(lb as *mut GpBrush);
                    GdipDeletePath(fp);
                }
            }
        }

        draw_text(
            g,
            &snap.status,
            body_font,
            RectF { X: sx(24.0), Y: sx(200.0), Width: fw - sx(48.0), Height: sx(24.0) },
            argb(255, 163, 170, 192),
            1,
            1,
        );
    }

    // 6. Subtle footer
    draw_text(
        g,
        "nebuladevstudios.com",
        foot_font,
        RectF { X: 0.0, Y: fh - sx(28.0), Width: fw, Height: sx(18.0) },
        argb(255, 114, 122, 142),
        1,
        1,
    );

    unsafe {
        GdipDeleteFont(title_font);
        GdipDeleteFontFamily(title_fam);
        GdipDeleteFont(mono_font);
        GdipDeleteFontFamily(mono_fam);
        GdipDeleteFont(body_font);
        GdipDeleteFontFamily(body_fam);
        GdipDeleteFont(btn_font);
        GdipDeleteFontFamily(btn_fam);
        GdipDeleteFont(foot_font);
        GdipDeleteFontFamily(foot_fam);
        GdipDeleteGraphics(g);

        BitBlt(hdc, 0, 0, w, h, mem_dc, 0, 0, SRCCOPY);
        SelectObject(mem_dc, old_bmp);
        DeleteObject(mem_bmp);
        DeleteDC(mem_dc);
        EndPaint(hwnd, &ps);
    }

    if let Some(ctx_cell) = APP_CTX.get() {
        if let Ok(mut ctx) = ctx_cell.lock() {
            ctx.close_rect = close_rect;
            ctx.retry_rect = retry_rect;
            ctx.open_rect = open_rect;
        }
    }
}

fn hit_test_area(x: f32, y: f32) -> HitArea {
    let ctx_cell = APP_CTX.get().unwrap();
    let ctx = ctx_cell.lock().unwrap();
    let snap = ctx.state.lock().unwrap();
    if snap.can_close && point_in_rect(x, y, ctx.close_rect) {
        return HitArea::Close;
    }
    if snap.error.is_some() {
        if point_in_rect(x, y, ctx.retry_rect) {
            return HitArea::Retry;
        }
        if point_in_rect(x, y, ctx.open_rect) {
            return HitArea::OpenDownload;
        }
    }
    HitArea::None
}

unsafe extern "system" fn wnd_proc(hwnd: HWND, msg: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    match msg {
        WM_CREATE => {
            const DWMWA_WINDOW_CORNER_PREFERENCE: u32 = 33;
            const DWMWCP_ROUND: i32 = 2;
            let pref: i32 = DWMWCP_ROUND;
            let _ = DwmSetWindowAttribute(
                hwnd,
                DWMWA_WINDOW_CORNER_PREFERENCE,
                &pref as *const i32 as *const std::ffi::c_void,
                std::mem::size_of::<i32>() as u32,
            );
            SetTimer(hwnd, TIMER_ANIM, 16, None);
            let _ = wparam;
            let _ = lparam as *const CREATESTRUCTW;
            0
        }
        WM_ERASEBKGND => 1,
        WM_TIMER => {
            if let Some(ctx_cell) = APP_CTX.get() {
                if let Ok(ctx) = ctx_cell.lock() {
                    if let Ok(mut s) = ctx.state.lock() {
                        if !s.indeterminate {
                            let diff = s.target_percent - s.display_percent;
                            s.display_percent += diff * 0.22;
                            if diff.abs() < 0.08 {
                                s.display_percent = s.target_percent;
                            }
                        }
                    }
                }
            }
            InvalidateRect(hwnd, null(), 0);
            0
        }
        WM_APP_REFRESH => {
            InvalidateRect(hwnd, null(), 0);
            0
        }
        WM_APP_QUIT => {
            PostQuitMessage(0);
            0
        }
        WM_NCHITTEST => {
            let x = (lparam & 0xFFFF) as i16 as i32;
            let y = ((lparam >> 16) & 0xFFFF) as i16 as i32;
            let mut pt = POINT { x, y };
            windows_sys::Win32::Graphics::Gdi::ScreenToClient(hwnd, &mut pt);
            let hit = hit_test_area(pt.x as f32, pt.y as f32);
            if hit != HitArea::None {
                HTCLIENT as LRESULT
            } else {
                HTCAPTION as LRESULT
            }
        }
        WM_SETCURSOR => {
            let cursor_id = if let Some(ctx_cell) = APP_CTX.get() {
                let hover = ctx_cell.lock().unwrap().hover;
                if hover != HitArea::None { IDC_HAND } else { IDC_ARROW }
            } else {
                IDC_ARROW
            };
            SetCursor(LoadCursorW(null_mut(), cursor_id));
            1
        }
        WM_MOUSEMOVE => {
            let x = (lparam & 0xFFFF) as i16 as f32;
            let y = ((lparam >> 16) & 0xFFFF) as i16 as f32;
            let hit = hit_test_area(x, y);
            if let Some(ctx_cell) = APP_CTX.get() {
                let mut ctx = ctx_cell.lock().unwrap();
                if ctx.hover != hit {
                    ctx.hover = hit;
                    InvalidateRect(hwnd, null(), 0);
                }
                if !ctx.tracking_mouse {
                    let mut tme = TRACKMOUSEEVENT {
                        cbSize: std::mem::size_of::<TRACKMOUSEEVENT>() as u32,
                        dwFlags: TME_LEAVE,
                        hwndTrack: hwnd,
                        dwHoverTime: 0,
                    };
                    TrackMouseEvent(&mut tme);
                    ctx.tracking_mouse = true;
                }
            }
            0
        }
        0x02A3 /* WM_MOUSELEAVE */ => {
            if let Some(ctx_cell) = APP_CTX.get() {
                let mut ctx = ctx_cell.lock().unwrap();
                ctx.tracking_mouse = false;
                if ctx.hover != HitArea::None {
                    ctx.hover = HitArea::None;
                    InvalidateRect(hwnd, null(), 0);
                }
            }
            0
        }
        WM_LBUTTONDOWN => {
            let x = (lparam & 0xFFFF) as i16 as f32;
            let y = ((lparam >> 16) & 0xFFFF) as i16 as f32;
            let hit = hit_test_area(x, y);
            match hit {
                HitArea::Close => {
                    let locked = APP_CTX
                        .get()
                        .map(|c| c.lock().unwrap().installing.load(Ordering::SeqCst))
                        .unwrap_or(false);
                    if !locked {
                        PostQuitMessage(0);
                    }
                }
                HitArea::OpenDownload => {
                    open_url_in_browser(DOWNLOAD_PAGE_URL);
                }
                HitArea::Retry => {
                    if let Some(ctx_cell) = APP_CTX.get() {
                        let (state, installing, hwnd_raw, preview, es) = {
                            let ctx = ctx_cell.lock().unwrap();
                            let s = ctx.state.lock().unwrap();
                            (
                                ctx.state.clone(),
                                ctx.installing.clone(),
                                ctx.hwnd_raw,
                                s.preview_mode,
                                s.is_spanish,
                            )
                        };
                        if !installing.load(Ordering::SeqCst) {
                            spawn_worker(state, installing, hwnd_raw, preview, es);
                        }
                    }
                }
                HitArea::None => {}
            }
            0
        }
        WM_CLOSE => {
            let locked = APP_CTX
                .get()
                .map(|c| c.lock().unwrap().installing.load(Ordering::SeqCst))
                .unwrap_or(false);
            if !locked {
                PostQuitMessage(0);
            }
            0
        }
        WM_PAINT => {
            paint_scene(hwnd);
            0
        }
        WM_DESTROY => {
            PostQuitMessage(0);
            0
        }
        _ => DefWindowProcW(hwnd, msg, wparam, lparam),
    }
}

fn main() {
    let preview_mode = std::env::args().any(|a| a == "--preview");
    let is_spanish = detect_is_spanish();
    let copy = copy_for_lang(is_spanish);

    let mut gdip_token: usize = 0;
    let gdip_input = GdiplusStartupInput {
        GdiplusVersion: 1,
        DebugEventCallback: 0,
        SuppressBackgroundThread: 0,
        SuppressExternalCodecs: 0,
    };
    unsafe {
        GdiplusStartup(&mut gdip_token, &gdip_input, null_mut());
    }

    let state = Arc::new(Mutex::new(UiState {
        version: String::new(),
        status: copy.checking.to_string(),
        target_percent: 0.0,
        display_percent: 0.0,
        indeterminate: true,
        can_close: true,
        error: None,
        is_spanish,
        preview_mode,
    }));
    let installing = Arc::new(AtomicBool::new(false));

    let _ = APP_CTX.set(Mutex::new(AppCtx {
        state: state.clone(),
        installing: installing.clone(),
        start_instant: Instant::now(),
        hover: HitArea::None,
        tracking_mouse: false,
        scale: 1.0,
        close_rect: RectF { X: 0.0, Y: 0.0, Width: 0.0, Height: 0.0 },
        retry_rect: RectF { X: 0.0, Y: 0.0, Width: 0.0, Height: 0.0 },
        open_rect: RectF { X: 0.0, Y: 0.0, Width: 0.0, Height: 0.0 },
        hwnd_raw: 0,
    }));

    unsafe {
        let hinstance = GetModuleHandleW(null());
        let class_name = to_wide("NebulaSetupWindow");
        let title = to_wide("Nebula Launcher Setup");
        let icon = LoadIconW(hinstance, 1 as *const u16);

        let wc = WNDCLASSW {
            style: 0,
            lpfnWndProc: Some(wnd_proc),
            cbClsExtra: 0,
            cbWndExtra: 0,
            hInstance: hinstance,
            hIcon: icon,
            hCursor: LoadCursorW(null_mut(), IDC_ARROW),
            hbrBackground: windows_sys::Win32::Graphics::Gdi::CreateSolidBrush(COLORREF::from(0x000F0A09u32)),
            lpszMenuName: null(),
            lpszClassName: class_name.as_ptr(),
        };
        RegisterClassW(&wc);

        let screen_w = GetSystemMetrics(SM_CXSCREEN);
        let screen_h = GetSystemMetrics(SM_CYSCREEN);
        let init_w = BASE_W as i32;
        let init_h = BASE_H as i32;
        let x = (screen_w - init_w) / 2;
        let y = (screen_h - init_h) / 2;

        let hwnd = CreateWindowExW(
            WS_EX_APPWINDOW,
            class_name.as_ptr(),
            title.as_ptr(),
            WS_POPUP,
            x,
            y,
            init_w,
            init_h,
            null_mut(),
            null_mut(),
            hinstance,
            null(),
        );
        if hwnd.is_null() {
            GdiplusShutdown(gdip_token);
            return;
        }

        let screen_dc = GetDC(hwnd);
        let dpi = if !screen_dc.is_null() {
            let d = GetDeviceCaps(screen_dc, LOGPIXELSX as i32);
            ReleaseDC(hwnd, screen_dc);
            d
        } else {
            96
        };
        let scale = if dpi > 0 { dpi as f32 / 96.0 } else { 1.0 };
        let scaled_w = (BASE_W * scale).round() as i32;
        let scaled_h = (BASE_H * scale).round() as i32;
        if let Some(ctx_cell) = APP_CTX.get() {
            let mut ctx = ctx_cell.lock().unwrap();
            ctx.scale = scale;
            ctx.hwnd_raw = hwnd as isize;
        }
        windows_sys::Win32::UI::WindowsAndMessaging::SetWindowPos(
            hwnd,
            null_mut(),
            (screen_w - scaled_w) / 2,
            (screen_h - scaled_h) / 2,
            scaled_w,
            scaled_h,
            0x0004, /* SWP_NOZORDER */
        );

        ShowWindow(hwnd, SW_SHOW);
        InvalidateRect(hwnd, null(), 0);

        spawn_worker(state, installing, hwnd as isize, preview_mode, is_spanish);

        let mut msg: MSG = std::mem::zeroed();
        while GetMessageW(&mut msg, null_mut(), 0, 0) > 0 {
            TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }

        GdiplusShutdown(gdip_token);
    }
}
