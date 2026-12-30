#![windows_subsystem = "windows"]

mod core;

use crate::core::{
    build_http_client, can_start_install, copy_for_lang, default_install_dir, detect_is_spanish,
    download_installer, fetch_latest_release, find_installed_launcher_exe, launch_detached,
    normalize_custom_install_dir, open_url_in_browser, pick_install_folder, run_silent_nsis,
    shorten_display_path, verify_minisign_signature, DOWNLOAD_PAGE_URL, EMBEDDED_PUBKEY_B64,
    PRIVACY_URL, TERMS_URL,
};
use std::ffi::OsStr;
use std::fs;
use std::os::windows::ffi::OsStrExt;
use std::path::PathBuf;
use std::ptr::{null, null_mut};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::thread;
use std::time::{Duration, Instant};
use windows_sys::Win32::Foundation::{COLORREF, HWND, LPARAM, LRESULT, POINT, RECT, WPARAM};
use windows_sys::Win32::Graphics::Dwm::DwmSetWindowAttribute;
use windows_sys::Win32::Graphics::Gdi::{
    BeginPaint, BitBlt, CreateCompatibleBitmap, CreateCompatibleDC, CreateSolidBrush, DeleteDC,
    DeleteObject, EndPaint, GetDC, GetDeviceCaps, InvalidateRect, ReleaseDC, ScreenToClient,
    SelectObject, LOGPIXELSX, PAINTSTRUCT, SRCCOPY,
};
use windows_sys::Win32::Graphics::GdiPlus::{
    GdipAddPathArc, GdipAddPathPolygon, GdipClosePathFigure, GdipCreateFont,
    GdipCreateFontFamilyFromName, GdipCreateFromHDC, GdipCreateLineBrushFromRect, GdipCreatePath,
    GdipCreatePathGradientFromPath, GdipCreatePen1, GdipCreateSolidFill, GdipCreateStringFormat,
    GdipDeleteBrush, GdipDeleteFont, GdipDeleteFontFamily, GdipDeleteGraphics, GdipDeletePath,
    GdipDeletePen, GdipDeleteStringFormat, GdipDrawLine, GdipDrawPath, GdipDrawString,
    GdipFillPath, GdipMeasureString, GdipSetPathGradientCenterColor,
    GdipSetPathGradientSurroundColorsWithCount, GdipSetSmoothingMode, GdipSetStringFormatAlign,
    GdipSetStringFormatLineAlign, GdipSetTextRenderingHint, GdipStringFormatGetGenericTypographic,
    GdiplusShutdown, GdiplusStartup, GdiplusStartupInput, GpBrush, GpFont, GpFontFamily,
    GpGraphics, GpLineGradient, GpPath, GpPathGradient, GpPen, GpSolidFill, GpStringFormat,
    PointF, RectF, SmoothingModeAntiAlias, TextRenderingHintClearTypeGridFit, UnitPixel,
};
use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
use windows_sys::Win32::UI::Input::KeyboardAndMouse::{TrackMouseEvent, TME_LEAVE, TRACKMOUSEEVENT};
use windows_sys::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DispatchMessageW, GetClientRect, GetMessageW,
    GetSystemMetrics, LoadCursorW, LoadIconW, PostMessageW, PostQuitMessage, RegisterClassW,
    SetCursor, SetTimer, SetWindowPos, ShowWindow, TranslateMessage, CREATESTRUCTW, HTCAPTION,
    HTCLIENT, IDC_ARROW, IDC_HAND, MSG, SM_CXSCREEN, SM_CYSCREEN, SW_SHOW, WM_CLOSE, WM_CREATE,
    WM_DESTROY, WM_ERASEBKGND, WM_LBUTTONDOWN, WM_MOUSEMOVE, WM_NCHITTEST, WM_PAINT, WM_SETCURSOR,
    WM_TIMER, WNDCLASSW, WS_EX_APPWINDOW, WS_POPUP,
};

const WM_APP_QUIT: u32 = 0x8001;
const WM_APP_REFRESH: u32 = 0x8002;
const TIMER_ANIM: usize = 1;
const BASE_W: f32 = 440.0;
const BASE_H: f32 = 368.0;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum ScreenState {
    Welcome,
    Installing,
}

#[derive(Clone, Debug)]
struct UiState {
    screen: ScreenState,
    install_dir: PathBuf,
    default_dir: PathBuf,
    accepted_terms: bool,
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
    ChangeDir,
    Checkbox,
    TermsLink,
    PrivacyLink,
    InstallBtn,
    Retry,
    OpenDownload,
}

struct HitRects {
    close: RectF,
    change_dir: RectF,
    checkbox: RectF,
    terms_link: RectF,
    privacy_link: RectF,
    install_btn: RectF,
    retry: RectF,
    open_download: RectF,
}

impl Default for HitRects {
    fn default() -> Self {
        let z = RectF { X: 0.0, Y: 0.0, Width: 0.0, Height: 0.0 };
        Self {
            close: z,
            change_dir: z,
            checkbox: z,
            terms_link: z,
            privacy_link: z,
            install_btn: z,
            retry: z,
            open_download: z,
        }
    }
}

struct AppCtx {
    state: Arc<Mutex<UiState>>,
    installing: Arc<AtomicBool>,
    start_instant: Instant,
    hover: HitArea,
    tracking_mouse: bool,
    scale: f32,
    rects: HitRects,
    hwnd_raw: isize,
}

static APP_CTX: OnceLock<Mutex<AppCtx>> = OnceLock::new();

fn to_wide(s: &str) -> Vec<u16> {
    OsStr::new(s).encode_wide().chain(Some(0)).collect()
}

const fn argb(a: u8, r: u8, g: u8, b: u8) -> u32 {
    ((a as u32) << 24) | ((r as u32) << 16) | ((g as u32) << 8) | (b as u32)
}

fn empty_rect() -> RectF {
    RectF { X: 0.0, Y: 0.0, Width: 0.0, Height: 0.0 }
}

fn point_in_rect(x: f32, y: f32, r: RectF) -> bool {
    r.Width > 0.0 && r.Height > 0.0 && x >= r.X && x <= r.X + r.Width && y >= r.Y && y <= r.Y + r.Height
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
    let mut out = empty_rect();
    unsafe {
        GdipCreateStringFormat(0x0000_0800 /* MeasureTrailingSpaces */, 0, &mut fmt);
        GdipMeasureString(g, w.as_ptr(), w.len() as i32, font, &layout, fmt, &mut out, null_mut(), null_mut());
        GdipDeleteStringFormat(fmt);
    }
    out
}

fn measure_typo(g: *mut GpGraphics, text: &str, font: *mut GpFont) -> RectF {
    let w = to_wide(text);
    let mut fmt: *mut GpStringFormat = null_mut();
    let layout = RectF { X: 0.0, Y: 0.0, Width: 1000.0, Height: 80.0 };
    let mut out = empty_rect();
    unsafe {
        GdipStringFormatGetGenericTypographic(&mut fmt);
        GdipMeasureString(g, w.as_ptr(), w.len() as i32, font, &layout, fmt, &mut out, null_mut(), null_mut());
    }
    out
}

fn draw_typo(g: *mut GpGraphics, text: &str, font: *mut GpFont, x: f32, y: f32, h: f32, color: u32) {
    let w = to_wide(text);
    let mut fmt: *mut GpStringFormat = null_mut();
    let mut brush: *mut GpSolidFill = null_mut();
    let rect = RectF { X: x, Y: y, Width: 1000.0, Height: h };
    unsafe {
        GdipStringFormatGetGenericTypographic(&mut fmt);
        GdipSetStringFormatAlign(fmt, 0);
        GdipSetStringFormatLineAlign(fmt, 1);
        GdipCreateSolidFill(color, &mut brush);
        GdipDrawString(g, w.as_ptr(), w.len() as i32, font, &rect, fmt, brush as *mut GpBrush);
        GdipDeleteBrush(brush as *mut GpBrush);
    }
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

fn set_progress_state(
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
        s.screen = ScreenState::Installing;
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
    custom_dir: Option<PathBuf>,
) {
    thread::spawn(move || {
        let copy = copy_for_lang(is_spanish);

        if preview_mode {
            installing.store(false, Ordering::SeqCst);
            set_progress_state(&state, hwnd_raw, Some(""), copy.checking, 0.0, true, true, None);
            thread::sleep(Duration::from_millis(1400));

            let total_mb = 5.8_f64;
            for step in 0..=40 {
                let pct = (step as f32 / 40.0) * 100.0;
                let cur_mb = total_mb * (step as f64 / 40.0);
                let msg = format!(
                    "{} v0.1.2 · {:.1} / {:.1} MB",
                    copy.downloading_prefix, cur_mb, total_mb
                );
                set_progress_state(&state, hwnd_raw, Some("0.1.2"), &msg, pct, false, true, None);
                thread::sleep(Duration::from_millis(80));
            }

            set_progress_state(&state, hwnd_raw, Some("0.1.2"), copy.verifying, 100.0, true, true, None);
            thread::sleep(Duration::from_millis(1500));

            set_progress_state(&state, hwnd_raw, Some("0.1.2"), copy.installing, 100.0, true, false, None);
            thread::sleep(Duration::from_millis(1500));

            set_progress_state(&state, hwnd_raw, Some("0.1.2"), copy.launching, 100.0, false, true, None);
            return;
        }

        installing.store(false, Ordering::SeqCst);
        set_progress_state(&state, hwnd_raw, Some(""), copy.checking, 0.0, true, true, None);

        let client = match build_http_client() {
            Ok(c) => c,
            Err(e) => {
                set_progress_state(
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
                set_progress_state(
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
                set_progress_state(&state, hwnd_raw, Some(&ver), &msg, pct, false, true, None);
            } else {
                let msg = format!(
                    "{} v{} · {:.1} MB",
                    copy.downloading_prefix,
                    ver,
                    downloaded as f64 / (1024.0 * 1024.0),
                );
                set_progress_state(&state, hwnd_raw, Some(&ver), &msg, 0.0, true, true, None);
            }
        }) {
            Ok(res) => res,
            Err(e) => {
                set_progress_state(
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

        set_progress_state(&state, hwnd_raw, Some(&ver), copy.verifying, 100.0, true, true, None);
        if let Err(e) = verify_minisign_signature(&bytes, &release.signature, EMBEDDED_PUBKEY_B64) {
            let _ = fs::remove_file(&temp_path);
            set_progress_state(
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
        set_progress_state(&state, hwnd_raw, Some(&ver), copy.installing, 100.0, true, false, None);
        if let Err(e) = run_silent_nsis(&temp_path, custom_dir.as_deref()) {
            installing.store(false, Ordering::SeqCst);
            let _ = fs::remove_file(&temp_path);
            set_progress_state(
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

        set_progress_state(&state, hwnd_raw, Some(&ver), copy.launching, 100.0, false, true, None);
        let _ = fs::remove_file(&temp_path);

        if let Some(exe) = find_installed_launcher_exe(custom_dir.as_deref()) {
            if let Err(e) = launch_detached(&exe) {
                set_progress_state(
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
            set_progress_state(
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

fn start_install_if_allowed() {
    let params = {
        let Some(ctx_cell) = APP_CTX.get() else { return };
        let ctx = ctx_cell.lock().unwrap();
        let mut s = ctx.state.lock().unwrap();
        if s.screen == ScreenState::Installing && s.error.is_none() {
            return;
        }
        if !can_start_install(s.accepted_terms) {
            return;
        }
        s.screen = ScreenState::Installing;
        s.error = None;
        let custom = normalize_custom_install_dir(Some(&s.install_dir), &s.default_dir);
        (
            ctx.state.clone(),
            ctx.installing.clone(),
            ctx.hwnd_raw,
            s.preview_mode,
            s.is_spanish,
            custom,
        )
    };
    let (state, installing, hwnd_raw, preview, es, custom) = params;
    spawn_worker(state, installing, hwnd_raw, preview, es, custom);
}

fn draw_logo_and_title(
    g: *mut GpGraphics,
    fw: f32,
    sx: impl Fn(f32) -> f32,
    logo_cy: f32,
    title_y: f32,
    badge_text: &str,
    pulse: f32,
    is_error: bool,
    title_font: *mut GpFont,
    mono_font: *mut GpFont,
) {
    let badge_scale = if is_error { 1.0 } else { 1.0 + pulse * 0.04 };
    let badge_size = sx(56.0) * badge_scale;
    let badge_x = fw * 0.5 - badge_size * 0.5;
    let badge_y = logo_cy - badge_size * 0.5;

    if !is_error {
        let glow_alpha = (28.0 + pulse * 32.0) as u8;
        draw_radial_glow(
            g,
            fw * 0.5,
            logo_cy,
            sx(54.0) * badge_scale,
            sx(46.0) * badge_scale,
            argb(glow_alpha, 139, 116, 255),
        );
    }

    let badge_path = make_round_rect(badge_x, badge_y, badge_size, badge_size, sx(15.0) * badge_scale);
    fill_solid(g, badge_path, argb(255, 17, 19, 27));
    let border_col = if is_error {
        argb(120, 248, 113, 113)
    } else {
        argb((34.0 + pulse * 30.0) as u8, 255, 255, 255)
    };
    stroke_path(g, badge_path, border_col, 1.0);
    unsafe { GdipDeletePath(badge_path) };

    let star = make_star_path(fw * 0.5, logo_cy, sx(15.0) * badge_scale, sx(4.2) * badge_scale);
    fill_solid(
        g,
        star,
        if is_error { argb(255, 248, 113, 113) } else { argb(255, 245, 246, 250) },
    );
    unsafe { GdipDeletePath(star) };

    let title_text = "Nebula Launcher";
    let title_m = measure_text(g, title_text, title_font, fw);
    let badge_m = if badge_text.is_empty() {
        empty_rect()
    } else {
        measure_text(g, badge_text, mono_font, sx(140.0))
    };
    let bw = if badge_text.is_empty() { 0.0 } else { badge_m.Width + sx(13.0) };
    let gap = if badge_text.is_empty() { 0.0 } else { sx(8.0) };
    let row_w = title_m.Width + gap + bw;
    let row_x = (fw - row_w) * 0.5;

    draw_text(
        g,
        title_text,
        title_font,
        RectF { X: row_x, Y: title_y, Width: title_m.Width + sx(8.0), Height: sx(28.0) },
        argb(255, 245, 246, 250),
        0,
        1,
    );

    if !badge_text.is_empty() {
        let vx = row_x + title_m.Width + gap;
        let vh = sx(18.0);
        let vy = title_y + sx(5.0);
        let vp = make_round_rect(vx, vy, bw, vh, vh * 0.5);
        fill_solid(g, vp, argb(38, 139, 116, 255));
        stroke_path(g, vp, argb(92, 139, 116, 255), 1.0);
        unsafe { GdipDeletePath(vp) };
        draw_text(
            g,
            badge_text,
            mono_font,
            RectF { X: vx, Y: vy, Width: bw, Height: vh },
            argb(255, 214, 206, 255),
            1,
            1,
        );
    }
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
    let pulse = (elapsed * 2.4).sin() * 0.5 + 0.5;
    let mut rects = HitRects::default();

    let mut g: *mut GpGraphics = null_mut();
    unsafe {
        GdipCreateFromHDC(mem_dc, &mut g);
        GdipSetSmoothingMode(g, SmoothingModeAntiAlias);
        GdipSetTextRenderingHint(g, TextRenderingHintClearTypeGridFit);
    }

    // Background + subtle violet aura + hairline frame + top sheen
    let bg = make_round_rect(0.0, 0.0, fw, fh, 0.0);
    fill_solid(g, bg, argb(255, 9, 10, 15));
    unsafe { GdipDeletePath(bg) };

    draw_radial_glow(g, fw * 0.5, fh * 0.14, fw * 0.48, fh * 0.46, argb(36, 139, 116, 255));

    let border_path = make_round_rect(0.5, 0.5, fw - 1.0, fh - 1.0, sx(8.0));
    stroke_path(g, border_path, argb(26, 255, 255, 255), 1.0);
    unsafe { GdipDeletePath(border_path) };

    let mut sheen_pen: *mut GpPen = null_mut();
    unsafe {
        GdipCreatePen1(argb(20, 255, 255, 255), 1.0, UnitPixel, &mut sheen_pen);
        GdipDrawLine(g, sheen_pen, sx(20.0), 1.5, fw - sx(20.0), 1.5);
        GdipDeletePen(sheen_pen);
    }

    // Close X button
    rects.close = RectF { X: fw - sx(38.0), Y: sx(10.0), Width: sx(28.0), Height: sx(28.0) };
    if hover == HitArea::Close && snap.can_close {
        let cr = make_round_rect(rects.close.X, rects.close.Y, rects.close.Width, rects.close.Height, sx(8.0));
        fill_solid(g, cr, argb(24, 255, 255, 255));
        unsafe { GdipDeletePath(cr) };
    }
    let x_color = if !snap.can_close {
        argb(56, 148, 156, 178)
    } else if hover == HitArea::Close {
        argb(255, 245, 246, 250)
    } else {
        argb(195, 148, 156, 178)
    };
    let cx_btn = rects.close.X + rects.close.Width * 0.5;
    let cy_btn = rects.close.Y + rects.close.Height * 0.5;
    let d_x = sx(4.5);
    let mut x_pen: *mut GpPen = null_mut();
    unsafe {
        GdipCreatePen1(x_color, sx(1.65), UnitPixel, &mut x_pen);
        GdipDrawLine(g, x_pen, cx_btn - d_x, cy_btn - d_x, cx_btn + d_x, cy_btn + d_x);
        GdipDrawLine(g, x_pen, cx_btn + d_x, cy_btn - d_x, cx_btn - d_x, cy_btn + d_x);
        GdipDeletePen(x_pen);
    }

    // Fonts
    let (title_fam, title_font) = make_font("Segoe UI", sx(19.0), 1);
    let (mono_fam, mono_font) = make_font("Consolas", sx(9.8), 1);
    let (label_fam, label_font) = make_font("Consolas", sx(9.5), 1);
    let (body_fam, body_font) = make_font("Segoe UI", sx(11.8), 0);
    let (body_ul_fam, body_ul_font) = make_font("Segoe UI", sx(11.8), 4 /* Underline */);
    let (btn_fam, btn_font) = make_font("Segoe UI", sx(12.2), 1);
    let (small_btn_fam, small_btn_font) = make_font("Segoe UI", sx(11.0), 1);
    let (foot_fam, foot_font) = make_font("Segoe UI", sx(9.8), 0);

    if snap.screen == ScreenState::Welcome {
        draw_logo_and_title(
            g, fw, sx, sx(68.0), sx(114.0), copy.setup_badge, pulse, false, title_font, mono_font,
        );

        // Install location card
        let card_x = sx(32.0);
        let card_w = fw - sx(64.0);
        draw_text(
            g,
            copy.install_dir_label,
            label_font,
            RectF { X: card_x + sx(2.0), Y: sx(160.0), Width: card_w, Height: sx(16.0) },
            argb(255, 134, 143, 164),
            0,
            1,
        );

        let box_y = sx(179.0);
        let box_h = sx(40.0);
        let bp = make_round_rect(card_x, box_y, card_w, box_h, sx(10.0));
        fill_solid(g, bp, argb(255, 17, 19, 27));
        stroke_path(g, bp, argb(24, 255, 255, 255), 1.0);
        unsafe { GdipDeletePath(bp) };

        let ch_m = measure_text(g, copy.change_dir, small_btn_font, sx(120.0));
        let ch_w = ch_m.Width + sx(20.0);
        let ch_h = sx(26.0);
        rects.change_dir = RectF {
            X: card_x + card_w - ch_w - sx(7.0),
            Y: box_y + (box_h - ch_h) * 0.5,
            Width: ch_w,
            Height: ch_h,
        };
        let cp = make_round_rect(
            rects.change_dir.X,
            rects.change_dir.Y,
            rects.change_dir.Width,
            rects.change_dir.Height,
            sx(7.0),
        );
        fill_solid(
            g,
            cp,
            if hover == HitArea::ChangeDir { argb(255, 34, 38, 54) } else { argb(255, 24, 27, 38) },
        );
        stroke_path(g, cp, argb(32, 255, 255, 255), 1.0);
        unsafe { GdipDeletePath(cp) };
        draw_text(
            g,
            copy.change_dir,
            small_btn_font,
            rects.change_dir,
            argb(255, 232, 236, 246),
            1,
            1,
        );

        let short_path = shorten_display_path(&snap.install_dir, 36);
        let path_w = rects.change_dir.X - (card_x + sx(12.0)) - sx(8.0);
        draw_text(
            g,
            &short_path,
            mono_font,
            RectF { X: card_x + sx(12.0), Y: box_y, Width: path_w, Height: box_h },
            argb(255, 212, 218, 234),
            0,
            1,
        );

        // Checkbox + clickable Terms / Privacy links (centered inline typographic runs)
        let w_pre = measure_typo(g, copy.terms_prefix, body_font).Width;
        let w_terms = measure_typo(g, copy.terms_link, body_ul_font).Width;
        let w_mid = measure_typo(g, copy.terms_middle, body_font).Width;
        let w_priv = measure_typo(g, copy.privacy_link, body_ul_font).Width;

        let cb_size = sx(15.5);
        let cb_gap = sx(8.5);
        let text_total_w = w_pre + w_terms + w_mid + w_priv;
        let line_total_w = cb_size + cb_gap + text_total_w;
        let line_x = (fw - line_total_w) * 0.5;
        let line_y = sx(236.0);
        let line_h = sx(22.0);

        let cb_x = line_x;
        let cb_y = line_y + (line_h - cb_size) * 0.5;
        let cbp = make_round_rect(cb_x, cb_y, cb_size, cb_size, sx(4.5));
        if snap.accepted_terms {
            fill_solid(g, cbp, argb(255, 139, 116, 255));
            stroke_path(g, cbp, argb(255, 167, 139, 250), 1.0);
            let mut ck_pen: *mut GpPen = null_mut();
            unsafe {
                GdipCreatePen1(argb(255, 245, 246, 250), sx(1.9), UnitPixel, &mut ck_pen);
                GdipDrawLine(
                    g,
                    ck_pen,
                    cb_x + cb_size * 0.24,
                    cb_y + cb_size * 0.52,
                    cb_x + cb_size * 0.43,
                    cb_y + cb_size * 0.72,
                );
                GdipDrawLine(
                    g,
                    ck_pen,
                    cb_x + cb_size * 0.43,
                    cb_y + cb_size * 0.72,
                    cb_x + cb_size * 0.77,
                    cb_y + cb_size * 0.30,
                );
                GdipDeletePen(ck_pen);
            }
        } else {
            fill_solid(g, cbp, argb(255, 17, 19, 27));
            stroke_path(
                g,
                cbp,
                if hover == HitArea::Checkbox {
                    argb(170, 139, 116, 255)
                } else {
                    argb(66, 255, 255, 255)
                },
                1.1,
            );
        }
        unsafe { GdipDeletePath(cbp) };

        let mut tx = cb_x + cb_size + cb_gap;
        draw_typo(g, copy.terms_prefix, body_font, tx, line_y, line_h, argb(255, 163, 170, 192));
        tx += w_pre;

        let terms_col = if hover == HitArea::TermsLink {
            argb(255, 224, 214, 255)
        } else {
            argb(255, 178, 160, 255)
        };
        draw_typo(g, copy.terms_link, body_ul_font, tx, line_y, line_h, terms_col);
        rects.terms_link = RectF { X: tx - sx(1.0), Y: line_y, Width: w_terms + sx(2.0), Height: line_h };
        tx += w_terms;

        draw_typo(g, copy.terms_middle, body_font, tx, line_y, line_h, argb(255, 163, 170, 192));
        tx += w_mid;

        let priv_col = if hover == HitArea::PrivacyLink {
            argb(255, 224, 214, 255)
        } else {
            argb(255, 178, 160, 255)
        };
        draw_typo(g, copy.privacy_link, body_ul_font, tx, line_y, line_h, priv_col);
        rects.privacy_link = RectF { X: tx - sx(1.0), Y: line_y, Width: w_priv + sx(2.0), Height: line_h };

        // Checkbox hitbox covers box + prefix text (excluding link rects, checked first in hit_test_area)
        rects.checkbox = RectF {
            X: cb_x - sx(4.0),
            Y: line_y - sx(3.0),
            Width: line_total_w + sx(8.0),
            Height: line_h + sx(6.0),
        };

        // Primary Install button (disabled until terms accepted)
        rects.install_btn = RectF { X: card_x, Y: sx(276.0), Width: card_w, Height: sx(42.0) };
        let ibp = make_round_rect(
            rects.install_btn.X,
            rects.install_btn.Y,
            rects.install_btn.Width,
            rects.install_btn.Height,
            sx(10.0),
        );
        if snap.accepted_terms {
            fill_solid(
                g,
                ibp,
                if hover == HitArea::InstallBtn {
                    argb(255, 255, 255, 255)
                } else {
                    argb(255, 245, 246, 250)
                },
            );
            draw_text(g, copy.install_btn, btn_font, rects.install_btn, argb(255, 9, 10, 15), 1, 1);
        } else {
            fill_solid(g, ibp, argb(255, 24, 27, 38));
            stroke_path(g, ibp, argb(22, 255, 255, 255), 1.0);
            draw_text(g, copy.install_btn, btn_font, rects.install_btn, argb(255, 104, 112, 134), 1, 1);
        }
        unsafe { GdipDeletePath(ibp) };

        // Subtle Mojang disclaimer footer
        draw_text(
            g,
            copy.disclaimer,
            foot_font,
            RectF { X: sx(16.0), Y: fh - sx(34.0), Width: fw - sx(32.0), Height: sx(22.0) },
            argb(255, 118, 126, 148),
            1,
            1,
        );
    } else {
        // State B — Installing / Progress (and error fallback)
        let ver_badge = if snap.version.is_empty() {
            String::new()
        } else {
            format!("v{}", snap.version)
        };
        let is_err = snap.error.is_some();
        let logo_cy = if is_err { sx(82.0) } else { sx(106.0) };
        let title_y = if is_err { sx(128.0) } else { sx(154.0) };

        draw_logo_and_title(
            g, fw, sx, logo_cy, title_y, &ver_badge, pulse, is_err, title_font, mono_font,
        );

        if let Some(err_text) = &snap.error {
            draw_text(
                g,
                err_text,
                body_font,
                RectF { X: sx(32.0), Y: sx(172.0), Width: fw - sx(64.0), Height: sx(62.0) },
                argb(255, 252, 165, 165),
                1,
                0,
            );

            let r_m = measure_text(g, copy.retry, btn_font, sx(160.0));
            let o_m = measure_text(g, copy.open_download, btn_font, sx(220.0));
            let rw = r_m.Width + sx(28.0);
            let ow = o_m.Width + sx(28.0);
            let bh = sx(34.0);
            let bgap = sx(10.0);
            let bx = (fw - (rw + bgap + ow)) * 0.5;
            let by = sx(250.0);

            rects.retry = RectF { X: bx, Y: by, Width: rw, Height: bh };
            rects.open_download = RectF { X: bx + rw + bgap, Y: by, Width: ow, Height: bh };

            let rp = make_round_rect(rects.retry.X, rects.retry.Y, rects.retry.Width, rects.retry.Height, sx(8.0));
            fill_solid(
                g,
                rp,
                if hover == HitArea::Retry { argb(255, 255, 255, 255) } else { argb(255, 245, 246, 250) },
            );
            unsafe { GdipDeletePath(rp) };
            draw_text(g, copy.retry, btn_font, rects.retry, argb(255, 9, 10, 15), 1, 1);

            let op = make_round_rect(
                rects.open_download.X,
                rects.open_download.Y,
                rects.open_download.Width,
                rects.open_download.Height,
                sx(8.0),
            );
            fill_solid(
                g,
                op,
                if hover == HitArea::OpenDownload { argb(255, 28, 32, 46) } else { argb(255, 17, 19, 27) },
            );
            stroke_path(g, op, argb(42, 255, 255, 255), 1.0);
            unsafe { GdipDeletePath(op) };
            draw_text(g, copy.open_download, btn_font, rects.open_download, argb(255, 245, 246, 250), 1, 1);
        } else {
            let track_x = sx(42.0);
            let track_w = fw - sx(84.0);
            let track_y = sx(214.0);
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
                            0,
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
                RectF { X: sx(28.0), Y: sx(232.0), Width: fw - sx(56.0), Height: sx(26.0) },
                argb(255, 163, 170, 192),
                1,
                1,
            );
        }

        draw_text(
            g,
            "nebuladevstudios.com",
            mono_font,
            RectF { X: 0.0, Y: fh - sx(32.0), Width: fw, Height: sx(20.0) },
            argb(255, 114, 122, 142),
            1,
            1,
        );
    }

    unsafe {
        GdipDeleteFont(title_font);
        GdipDeleteFontFamily(title_fam);
        GdipDeleteFont(mono_font);
        GdipDeleteFontFamily(mono_fam);
        GdipDeleteFont(label_font);
        GdipDeleteFontFamily(label_fam);
        GdipDeleteFont(body_font);
        GdipDeleteFontFamily(body_fam);
        GdipDeleteFont(body_ul_font);
        GdipDeleteFontFamily(body_ul_fam);
        GdipDeleteFont(btn_font);
        GdipDeleteFontFamily(btn_fam);
        GdipDeleteFont(small_btn_font);
        GdipDeleteFontFamily(small_btn_fam);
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
            ctx.rects = rects;
        }
    }
}

fn hit_test_area(x: f32, y: f32) -> HitArea {
    let ctx_cell = APP_CTX.get().unwrap();
    let ctx = ctx_cell.lock().unwrap();
    let snap = ctx.state.lock().unwrap();
    if snap.can_close && point_in_rect(x, y, ctx.rects.close) {
        return HitArea::Close;
    }
    if snap.screen == ScreenState::Welcome {
        if point_in_rect(x, y, ctx.rects.change_dir) {
            return HitArea::ChangeDir;
        }
        // Check links BEFORE checkbox rectangle so link clicks open browser instead of toggling box.
        if point_in_rect(x, y, ctx.rects.terms_link) {
            return HitArea::TermsLink;
        }
        if point_in_rect(x, y, ctx.rects.privacy_link) {
            return HitArea::PrivacyLink;
        }
        if point_in_rect(x, y, ctx.rects.checkbox) {
            return HitArea::Checkbox;
        }
        if snap.accepted_terms && point_in_rect(x, y, ctx.rects.install_btn) {
            return HitArea::InstallBtn;
        }
    } else if snap.error.is_some() {
        if point_in_rect(x, y, ctx.rects.retry) {
            return HitArea::Retry;
        }
        if point_in_rect(x, y, ctx.rects.open_download) {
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
                        if s.screen == ScreenState::Installing && !s.indeterminate {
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
            ScreenToClient(hwnd, &mut pt);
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
                HitArea::ChangeDir => {
                    let (current_dir, title) = {
                        let ctx = APP_CTX.get().unwrap().lock().unwrap();
                        let s = ctx.state.lock().unwrap();
                        (s.install_dir.clone(), copy_for_lang(s.is_spanish).pick_folder_title)
                    };
                    if let Some(picked) = pick_install_folder(hwnd, title, &current_dir) {
                        let ctx = APP_CTX.get().unwrap().lock().unwrap();
                        ctx.state.lock().unwrap().install_dir = picked;
                        InvalidateRect(hwnd, null(), 0);
                    }
                }
                HitArea::Checkbox => {
                    if let Some(ctx_cell) = APP_CTX.get() {
                        let ctx = ctx_cell.lock().unwrap();
                        let mut s = ctx.state.lock().unwrap();
                        s.accepted_terms = !s.accepted_terms;
                        InvalidateRect(hwnd, null(), 0);
                    }
                }
                HitArea::TermsLink => {
                    open_url_in_browser(TERMS_URL);
                }
                HitArea::PrivacyLink => {
                    open_url_in_browser(PRIVACY_URL);
                }
                HitArea::InstallBtn | HitArea::Retry => {
                    start_install_if_allowed();
                }
                HitArea::OpenDownload => {
                    open_url_in_browser(DOWNLOAD_PAGE_URL);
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
    let def_dir = default_install_dir();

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
        screen: ScreenState::Welcome,
        install_dir: def_dir.clone(),
        default_dir: def_dir,
        accepted_terms: false,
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
        state,
        installing,
        start_instant: Instant::now(),
        hover: HitArea::None,
        tracking_mouse: false,
        scale: 1.0,
        rects: HitRects::default(),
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
            hbrBackground: CreateSolidBrush(COLORREF::from(0x000F0A09u32)),
            lpszMenuName: null(),
            lpszClassName: class_name.as_ptr(),
        };
        RegisterClassW(&wc);

        let screen_w = GetSystemMetrics(SM_CXSCREEN);
        let screen_h = GetSystemMetrics(SM_CYSCREEN);
        let init_w = BASE_W as i32;
        let init_h = BASE_H as i32;

        let hwnd = CreateWindowExW(
            WS_EX_APPWINDOW,
            class_name.as_ptr(),
            title.as_ptr(),
            WS_POPUP,
            (screen_w - init_w) / 2,
            (screen_h - init_h) / 2,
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
        SetWindowPos(
            hwnd,
            null_mut(),
            (screen_w - scaled_w) / 2,
            (screen_h - scaled_h) / 2,
            scaled_w,
            scaled_h,
            0x0004,
        );

        ShowWindow(hwnd, SW_SHOW);
        InvalidateRect(hwnd, null(), 0);

        let mut msg: MSG = std::mem::zeroed();
        while GetMessageW(&mut msg, null_mut(), 0, 0) > 0 {
            TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }

        GdiplusShutdown(gdip_token);
    }
}
