use crate::core::{
    build_http_client, can_start_install, ParsedRelease, DIRECT_RELEASES_URL, PRIVACY_URL,
    TERMS_URL,
};
use crate::linux::{
    download_and_verify_linux_appimage, fetch_latest_linux_release, install_linux_from_bytes,
    launch_appimage_detached, linux_copy_for_lang, open_url_linux, pick_linux_folder,
    resolve_linux_paths, uninstall_linux_at_paths, validate_install_dir, LinuxInstallOptions,
    LinuxPaths, ICON_256_PNG,
};
use eframe::egui::{
    self, Align, Button, Checkbox, Color32, ColorImage, CornerRadius, Frame, Layout,
    Margin, ProgressBar, RichText, Stroke, TextureHandle, TextureOptions, Vec2, ViewportBuilder,
    ViewportCommand,
};
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver};
use std::sync::Arc;
use std::thread;

const BG: Color32 = Color32::from_rgb(0x09, 0x09, 0x0B);
const SURFACE: Color32 = Color32::from_rgb(0x11, 0x11, 0x13);
const SURFACE_2: Color32 = Color32::from_rgb(0x18, 0x18, 0x1B);
const BORDER: Color32 = Color32::from_rgb(0x1F, 0x1F, 0x23);
const BORDER_HOVER: Color32 = Color32::from_rgb(0x27, 0x27, 0x2A);
const TEXT_PRIMARY: Color32 = Color32::from_rgb(0xFA, 0xFA, 0xFA);
const TEXT_MUTED: Color32 = Color32::from_rgb(0xA1, 0xA1, 0xAA);
const TEXT_SUBTLE: Color32 = Color32::from_rgb(0x71, 0x71, 0x7A);

#[derive(Clone, Copy, PartialEq, Eq)]
enum WizardStep {
    Welcome,
    Options,
    Installing,
    Done,
    Uninstall,
    UninstallDone,
}

enum WorkerEvent {
    ReleaseLoaded(Result<ParsedRelease, String>),
    Stage {
        status_key: &'static str,
        progress: f32,
        downloaded: u64,
        total: u64,
    },
    InstallDone {
        appimage_path: PathBuf,
        version: String,
    },
    InstallCancelled,
    InstallError(&'static str),
}

struct LinuxWizardApp {
    step: WizardStep,
    is_spanish: bool,
    paths: LinuxPaths,
    install_dir_text: String,
    create_app_menu: bool,
    create_desktop_shortcut: bool,
    register_protocol: bool,
    accepted_terms: bool,
    picker_note: Option<String>,
    dir_error: Option<String>,

    release: Option<ParsedRelease>,
    release_loading: bool,
    release_error: bool,

    status_key: &'static str,
    progress: f32,
    downloaded_bytes: u64,
    total_bytes: u64,
    install_error_key: Option<&'static str>,
    cancelled_notice: bool,
    installed_appimage: Option<PathBuf>,
    installed_version: String,
    cancel_flag: Arc<AtomicBool>,
    rx: Receiver<WorkerEvent>,
    tx: mpsc::Sender<WorkerEvent>,

    purge_user_data: bool,
    uninstall_error: Option<String>,
    logo_tex: Option<TextureHandle>,
    preview_mode: bool,
}

impl LinuxWizardApp {
    fn new(
        cc: &eframe::CreationContext<'_>,
        uninstall_mode: bool,
        preview_mode: bool,
    ) -> Self {
        apply_obsidian_theme(&cc.egui_ctx);
        let is_spanish = crate::core::detect_is_spanish();
        let paths = resolve_linux_paths();
        let install_dir_text = paths.default_install_dir.to_string_lossy().into_owned();
        let (tx, rx) = mpsc::channel();
        let logo_tex = load_logo_texture(&cc.egui_ctx);

        let mut app = Self {
            step: if uninstall_mode {
                WizardStep::Uninstall
            } else {
                WizardStep::Welcome
            },
            is_spanish,
            paths,
            install_dir_text,
            create_app_menu: true,
            create_desktop_shortcut: true,
            register_protocol: true,
            accepted_terms: false,
            picker_note: None,
            dir_error: None,
            release: None,
            release_loading: false,
            release_error: false,
            status_key: "checking",
            progress: 0.0,
            downloaded_bytes: 0,
            total_bytes: 0,
            install_error_key: None,
            cancelled_notice: false,
            installed_appimage: None,
            installed_version: String::new(),
            cancel_flag: Arc::new(AtomicBool::new(false)),
            rx,
            tx,
            purge_user_data: false,
            uninstall_error: None,
            logo_tex,
            preview_mode,
        };

        if !uninstall_mode && !preview_mode {
            app.spawn_fetch_release(cc.egui_ctx.clone());
        } else if preview_mode {
            app.release = Some(ParsedRelease {
                version: env!("CARGO_PKG_VERSION").to_string(),
                url: String::new(),
                signature: String::new(),
                notes: String::new(),
                pub_date: String::new(),
            });
        }
        app
    }

    fn spawn_fetch_release(&mut self, ctx: egui::Context) {
        self.release_loading = true;
        self.release_error = false;
        let tx = self.tx.clone();
        thread::spawn(move || {
            let res = build_http_client().and_then(|c| fetch_latest_linux_release(&c));
            let _ = tx.send(WorkerEvent::ReleaseLoaded(res));
            ctx.request_repaint();
        });
    }

    fn start_install(&mut self, ctx: egui::Context) {
        self.dir_error = None;
        let valid_dir = match validate_install_dir(&PathBuf::from(&self.install_dir_text)) {
            Ok(p) => p,
            Err(_) => {
                self.dir_error = Some(linux_copy_for_lang(self.is_spanish).err_invalid_dir.to_string());
                return;
            }
        };
        if !can_start_install(self.accepted_terms) {
            return;
        }

        self.step = WizardStep::Installing;
        self.install_error_key = None;
        self.cancelled_notice = false;
        self.status_key = "checking";
        self.progress = 0.0;
        self.downloaded_bytes = 0;
        self.total_bytes = 0;
        self.cancel_flag = Arc::new(AtomicBool::new(false));

        let tx = self.tx.clone();
        let cancel = self.cancel_flag.clone();
        let options = LinuxInstallOptions {
            install_dir: valid_dir,
            create_app_menu: self.create_app_menu,
            create_desktop_shortcut: self.create_desktop_shortcut,
            register_protocol: self.register_protocol,
            is_spanish: self.is_spanish,
        };
        let paths = self.paths.clone();
        let known_release = self.release.clone();
        let preview = self.preview_mode;

        thread::spawn(move || {
            if preview {
                let _ = tx.send(WorkerEvent::Stage {
                    status_key: "downloading",
                    progress: 0.45,
                    downloaded: 34 * 1024 * 1024,
                    total: 75 * 1024 * 1024,
                });
                ctx.request_repaint();
                thread::sleep(std::time::Duration::from_millis(600));
                let _ = tx.send(WorkerEvent::Stage {
                    status_key: "verifying",
                    progress: 1.0,
                    downloaded: 75 * 1024 * 1024,
                    total: 75 * 1024 * 1024,
                });
                ctx.request_repaint();
                thread::sleep(std::time::Duration::from_millis(500));
                let _ = tx.send(WorkerEvent::InstallDone {
                    appimage_path: options.install_dir.join("NebulaLauncher.AppImage"),
                    version: env!("CARGO_PKG_VERSION").to_string(),
                });
                ctx.request_repaint();
                return;
            }

            let release = match known_release {
                Some(r) => r,
                None => match build_http_client().and_then(|c| fetch_latest_linux_release(&c)) {
                    Ok(r) => r,
                    Err(_) => {
                        let _ = tx.send(WorkerEvent::InstallError("err_manifest"));
                        ctx.request_repaint();
                        return;
                    }
                },
            };

            let tx_prog = tx.clone();
            let ctx_prog = ctx.clone();
            let (temp_path, bytes) =
                match download_and_verify_linux_appimage(&release, &cancel, |done, total| {
                    let frac = if total > 0 {
                        (done as f32 / total as f32).clamp(0.0, 1.0)
                    } else {
                        0.0
                    };
                    let _ = tx_prog.send(WorkerEvent::Stage {
                        status_key: "downloading",
                        progress: frac,
                        downloaded: done,
                        total,
                    });
                    ctx_prog.request_repaint();
                }) {
                    Ok(res) => res,
                    Err(e) if e == "__CANCELLED__" => {
                        let _ = tx.send(WorkerEvent::InstallCancelled);
                        ctx.request_repaint();
                        return;
                    }
                    Err(e) if e.starts_with("SHA256_ERR:") => {
                        let _ = tx.send(WorkerEvent::InstallError("err_checksum"));
                        ctx.request_repaint();
                        return;
                    }
                    Err(e) if e.starts_with("SIG_ERR:") => {
                        let _ = tx.send(WorkerEvent::InstallError("err_signature"));
                        ctx.request_repaint();
                        return;
                    }
                    Err(_) => {
                        let _ = tx.send(WorkerEvent::InstallError("err_download"));
                        ctx.request_repaint();
                        return;
                    }
                };

            let _ = tx.send(WorkerEvent::Stage {
                status_key: "installing",
                progress: 1.0,
                downloaded: bytes.len() as u64,
                total: bytes.len() as u64,
            });
            ctx.request_repaint();

            let install_res =
                install_linux_from_bytes(&bytes, &options, &paths, &release.version, true);
            let _ = fs::remove_file(&temp_path);

            match install_res {
                Ok(report) => {
                    let _ = tx.send(WorkerEvent::InstallDone {
                        appimage_path: report.appimage_path,
                        version: report.version,
                    });
                }
                Err(_) => {
                    let _ = tx.send(WorkerEvent::InstallError("err_install"));
                }
            }
            ctx.request_repaint();
        });
    }

    fn drain_events(&mut self) {
        while let Ok(ev) = self.rx.try_recv() {
            match ev {
                WorkerEvent::ReleaseLoaded(Ok(rel)) => {
                    self.release_loading = false;
                    self.release_error = false;
                    self.release = Some(rel);
                }
                WorkerEvent::ReleaseLoaded(Err(_)) => {
                    self.release_loading = false;
                    self.release_error = true;
                }
                WorkerEvent::Stage {
                    status_key,
                    progress,
                    downloaded,
                    total,
                } => {
                    self.status_key = status_key;
                    self.progress = progress;
                    self.downloaded_bytes = downloaded;
                    self.total_bytes = total;
                }
                WorkerEvent::InstallDone {
                    appimage_path,
                    version,
                } => {
                    self.installed_appimage = Some(appimage_path);
                    self.installed_version = version;
                    self.install_error_key = None;
                    self.step = WizardStep::Done;
                }
                WorkerEvent::InstallCancelled => {
                    self.cancelled_notice = true;
                    self.install_error_key = None;
                    self.step = WizardStep::Options;
                }
                WorkerEvent::InstallError(key) => {
                    self.install_error_key = Some(key);
                }
            }
        }
    }

    fn render_header(&mut self, ui: &mut egui::Ui, copy: crate::linux::LinuxCopySet) {
        ui.horizontal(|ui| {
            if let Some(tex) = &self.logo_tex {
                ui.image((tex.id(), Vec2::splat(34.0)));
                ui.add_space(6.0);
            }
            ui.vertical(|ui| {
                ui.horizontal(|ui| {
                    ui.label(
                        RichText::new("Nebula Launcher")
                            .size(17.0)
                            .strong()
                            .color(TEXT_PRIMARY),
                    );
                    Frame::new()
                        .fill(SURFACE_2)
                        .stroke(Stroke::new(1.0, BORDER_HOVER))
                        .corner_radius(CornerRadius::same(5))
                        .inner_margin(Margin::symmetric(6, 2))
                        .show(ui, |ui| {
                            ui.label(RichText::new(copy.badge).size(10.0).color(TEXT_MUTED));
                        });
                });
                ui.label(RichText::new(copy.subtitle).size(11.0).color(TEXT_SUBTLE));
            });

            ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                if ui
                    .add(lang_pill("EN", !self.is_spanish))
                    .clicked()
                {
                    self.is_spanish = false;
                }
                if ui
                    .add(lang_pill("ES", self.is_spanish))
                    .clicked()
                {
                    self.is_spanish = true;
                }
            });
        });
        ui.add_space(10.0);
        ui.separator();
        ui.add_space(10.0);
    }
}

impl eframe::App for LinuxWizardApp {
    fn update(&mut self, ctx: &egui::Context, _frame: &mut eframe::Frame) {
        self.drain_events();
        let copy = linux_copy_for_lang(self.is_spanish);

        let root_frame = Frame::new()
            .fill(BG)
            .inner_margin(Margin::same(22));

        egui::CentralPanel::default()
            .frame(root_frame)
            .show(ctx, |ui| {
                self.render_header(ui, copy);

                match self.step {
                    WizardStep::Welcome => {
                        ui.add_space(6.0);
                        card_frame().show(ui, |ui| {
                            ui.set_width(ui.available_width());
                            ui.label(
                                RichText::new(copy.welcome_body)
                                    .size(13.0)
                                    .color(TEXT_PRIMARY),
                            );
                            ui.add_space(12.0);
                            ui.horizontal(|ui| {
                                ui.label(
                                    RichText::new(format!("{}:", copy.version_label))
                                        .size(12.0)
                                        .color(TEXT_MUTED),
                                );
                                if let Some(rel) = &self.release {
                                    ui.label(
                                        RichText::new(format!("v{}", rel.version))
                                            .size(12.0)
                                            .strong()
                                            .color(TEXT_PRIMARY),
                                    );
                                } else if self.release_loading {
                                    ui.label(
                                        RichText::new(copy.version_loading)
                                            .size(12.0)
                                            .color(TEXT_MUTED),
                                    );
                                } else if self.release_error {
                                    ui.label(
                                        RichText::new(copy.version_error)
                                            .size(12.0)
                                            .color(TEXT_MUTED),
                                    );
                                    if ui
                                        .add(secondary_button(copy.retry_btn))
                                        .clicked()
                                    {
                                        self.spawn_fetch_release(ctx.clone());
                                    }
                                }
                            });
                        });

                        if self.release_error {
                            ui.add_space(8.0);
                            ui.label(
                                RichText::new(copy.err_manifest)
                                    .size(11.5)
                                    .color(TEXT_MUTED),
                            );
                            if ui
                                .link(
                                    RichText::new(copy.direct_downloads)
                                        .size(11.5)
                                        .underline()
                                        .color(TEXT_PRIMARY),
                                )
                                .clicked()
                            {
                                open_url_linux(DIRECT_RELEASES_URL);
                            }
                        }

                        ui.with_layout(Layout::bottom_up(Align::Min), |ui| {
                            ui.label(RichText::new(copy.disclaimer).size(10.0).color(TEXT_SUBTLE));
                            ui.add_space(10.0);
                            ui.horizontal(|ui| {
                                if ui
                                    .link(
                                        RichText::new(copy.direct_downloads)
                                            .size(11.0)
                                            .color(TEXT_SUBTLE),
                                    )
                                    .clicked()
                                {
                                    open_url_linux(DIRECT_RELEASES_URL);
                                }
                                ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                                    if ui.add(primary_button(copy.continue_btn)).clicked() {
                                        self.step = WizardStep::Options;
                                    }
                                });
                            });
                        });
                    }
                    WizardStep::Options => {
                        if self.cancelled_notice {
                            card_frame().show(ui, |ui| {
                                ui.set_width(ui.available_width());
                                ui.label(
                                    RichText::new(copy.cancelled_msg)
                                        .size(11.5)
                                        .color(TEXT_MUTED),
                                );
                            });
                            ui.add_space(8.0);
                        }

                        ui.label(
                            RichText::new(copy.install_dir_label)
                                .size(10.5)
                                .color(TEXT_MUTED),
                        );
                        ui.add_space(4.0);
                        ui.horizontal(|ui| {
                            ui.add(
                                egui::TextEdit::singleline(&mut self.install_dir_text)
                                    .desired_width(ui.available_width() - 88.0),
                            );
                            if ui.add(secondary_button(copy.choose_folder)).clicked() {
                                self.picker_note = None;
                                match pick_linux_folder(
                                    &PathBuf::from(&self.install_dir_text),
                                    copy.install_dir_label,
                                ) {
                                    Ok(Some(picked)) => {
                                        self.install_dir_text =
                                            picked.to_string_lossy().into_owned();
                                        self.dir_error = None;
                                    }
                                    Ok(None) => {}
                                    Err(_) => {
                                        self.picker_note = Some(copy.picker_fallback.to_string());
                                    }
                                }
                            }
                        });
                        if let Some(note) = &self.picker_note {
                            ui.label(RichText::new(note).size(10.5).color(TEXT_SUBTLE));
                        }
                        if let Some(err) = &self.dir_error {
                            ui.label(RichText::new(err).size(11.0).color(TEXT_PRIMARY));
                        }

                        ui.add_space(10.0);
                        card_frame().show(ui, |ui| {
                            ui.set_width(ui.available_width());
                            ui.add(Checkbox::new(&mut self.create_app_menu, copy.opt_app_menu));
                            ui.add(Checkbox::new(
                                &mut self.create_desktop_shortcut,
                                copy.opt_desktop,
                            ));
                            ui.add(Checkbox::new(&mut self.register_protocol, copy.opt_protocol));
                        });

                        ui.add_space(10.0);
                        ui.horizontal_wrapped(|ui| {
                            ui.checkbox(&mut self.accepted_terms, copy.terms_prefix);
                            if ui
                                .link(
                                    RichText::new(copy.terms_link)
                                        .underline()
                                        .color(TEXT_PRIMARY),
                                )
                                .clicked()
                            {
                                open_url_linux(TERMS_URL);
                            }
                            ui.label(RichText::new(copy.terms_mid).color(TEXT_MUTED));
                            if ui
                                .link(
                                    RichText::new(copy.privacy_link)
                                        .underline()
                                        .color(TEXT_PRIMARY),
                                )
                                .clicked()
                            {
                                open_url_linux(PRIVACY_URL);
                            }
                        });

                        ui.with_layout(Layout::bottom_up(Align::Min), |ui| {
                            ui.label(RichText::new(copy.disclaimer).size(10.0).color(TEXT_SUBTLE));
                            ui.add_space(10.0);
                            ui.horizontal(|ui| {
                                if ui.add(secondary_button(copy.back_btn)).clicked() {
                                    self.step = WizardStep::Welcome;
                                }
                                ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                                    let valid_input = !self.install_dir_text.trim().is_empty();
                                    let enabled =
                                        can_start_install(self.accepted_terms) && valid_input;
                                    if ui
                                        .add_enabled(enabled, primary_button(copy.install_btn))
                                        .clicked()
                                    {
                                        self.start_install(ctx.clone());
                                    }
                                });
                            });
                        });
                    }
                    WizardStep::Installing => {
                        ui.add_space(14.0);
                        let msg = if let Some(err_key) = self.install_error_key {
                            match err_key {
                                "err_manifest" => copy.err_manifest.to_string(),
                                "err_checksum" => copy.err_checksum.to_string(),
                                "err_signature" => copy.err_signature.to_string(),
                                "err_install" => copy.err_install.to_string(),
                                _ => copy.err_download.to_string(),
                            }
                        } else if self.status_key == "downloading" && self.total_bytes > 0 {
                            format!(
                                "{} · {:.1} / {:.1} MB",
                                copy.downloading_prefix,
                                self.downloaded_bytes as f64 / (1024.0 * 1024.0),
                                self.total_bytes as f64 / (1024.0 * 1024.0),
                            )
                        } else if self.status_key == "verifying" {
                            copy.verifying.to_string()
                        } else if self.status_key == "installing" {
                            copy.installing.to_string()
                        } else {
                            copy.checking.to_string()
                        };

                        card_frame().show(ui, |ui| {
                            ui.set_width(ui.available_width());
                            ui.label(RichText::new(&msg).size(12.5).color(TEXT_PRIMARY));
                            ui.add_space(12.0);
                            ui.add(
                                ProgressBar::new(self.progress)
                                    .fill(TEXT_PRIMARY)
                                    .desired_width(ui.available_width())
                                    .desired_height(6.0),
                            );
                        });

                        ui.with_layout(Layout::bottom_up(Align::Min), |ui| {
                            ui.label(RichText::new(copy.disclaimer).size(10.0).color(TEXT_SUBTLE));
                            ui.add_space(10.0);
                            ui.horizontal(|ui| {
                                if self.install_error_key.is_some() {
                                    if ui
                                        .link(
                                            RichText::new(copy.direct_downloads)
                                                .underline()
                                                .color(TEXT_MUTED),
                                        )
                                        .clicked()
                                    {
                                        open_url_linux(DIRECT_RELEASES_URL);
                                    }
                                    ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                                        if ui.add(primary_button(copy.retry_btn)).clicked() {
                                            self.start_install(ctx.clone());
                                        }
                                        if ui.add(secondary_button(copy.close_btn)).clicked() {
                                            ctx.send_viewport_cmd(ViewportCommand::Close);
                                        }
                                    });
                                } else {
                                    ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                                        if ui.add(secondary_button(copy.cancel_btn)).clicked() {
                                            self.cancel_flag.store(true, Ordering::SeqCst);
                                        }
                                    });
                                }
                            });
                        });
                    }
                    WizardStep::Done => {
                        ui.add_space(14.0);
                        card_frame().show(ui, |ui| {
                            ui.set_width(ui.available_width());
                            ui.label(
                                RichText::new(format!("✓  {}", copy.done_title))
                                    .size(16.0)
                                    .strong()
                                    .color(TEXT_PRIMARY),
                            );
                            ui.add_space(6.0);
                            ui.label(
                                RichText::new(copy.done_body)
                                    .size(12.5)
                                    .color(TEXT_MUTED),
                            );
                            if !self.installed_version.is_empty() {
                                ui.add_space(4.0);
                                ui.label(
                                    RichText::new(format!("v{}", self.installed_version))
                                        .size(11.0)
                                        .color(TEXT_SUBTLE),
                                );
                            }
                            if self.install_error_key == Some("err_launch") {
                                ui.add_space(8.0);
                                ui.label(
                                    RichText::new(copy.err_launch)
                                        .size(11.5)
                                        .color(TEXT_PRIMARY),
                                );
                            }
                        });

                        ui.with_layout(Layout::bottom_up(Align::Min), |ui| {
                            ui.label(RichText::new(copy.disclaimer).size(10.0).color(TEXT_SUBTLE));
                            ui.add_space(10.0);
                            ui.horizontal(|ui| {
                                ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                                    if ui.add(primary_button(copy.launch_btn)).clicked() {
                                        if let Some(appimage) = &self.installed_appimage {
                                            if !self.preview_mode {
                                                if launch_appimage_detached(appimage).is_err() {
                                                    self.install_error_key = Some("err_launch");
                                                    return;
                                                }
                                            }
                                        }
                                        ctx.send_viewport_cmd(ViewportCommand::Close);
                                    }
                                    if ui.add(secondary_button(copy.close_btn)).clicked() {
                                        ctx.send_viewport_cmd(ViewportCommand::Close);
                                    }
                                });
                            });
                        });
                    }
                    WizardStep::Uninstall => {
                        ui.add_space(8.0);
                        card_frame().show(ui, |ui| {
                            ui.set_width(ui.available_width());
                            ui.label(
                                RichText::new(copy.uninstall_title)
                                    .size(15.0)
                                    .strong()
                                    .color(TEXT_PRIMARY),
                            );
                            ui.add_space(6.0);
                            ui.label(
                                RichText::new(copy.uninstall_body)
                                    .size(12.5)
                                    .color(TEXT_MUTED),
                            );
                            ui.add_space(8.0);
                            ui.label(
                                RichText::new(copy.uninstall_keep_data)
                                    .size(12.0)
                                    .color(TEXT_PRIMARY),
                            );
                            ui.add_space(10.0);
                            ui.add(Checkbox::new(
                                &mut self.purge_user_data,
                                copy.uninstall_purge,
                            ));
                        });
                        if let Some(err) = &self.uninstall_error {
                            ui.add_space(6.0);
                            ui.label(RichText::new(err).size(11.0).color(TEXT_PRIMARY));
                        }

                        ui.with_layout(Layout::bottom_up(Align::Min), |ui| {
                            ui.horizontal(|ui| {
                                ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                                    if ui.add(primary_button(copy.uninstall_btn)).clicked() {
                                        let home = std::env::var("HOME")
                                            .map(PathBuf::from)
                                            .unwrap_or_else(|_| PathBuf::from("/tmp"));
                                        match uninstall_linux_at_paths(
                                            &self.paths.default_install_dir,
                                            &self.paths,
                                            &home,
                                            self.purge_user_data,
                                            true,
                                        ) {
                                            Ok(_) => {
                                                self.uninstall_error = None;
                                                self.step = WizardStep::UninstallDone;
                                            }
                                            Err(e) => {
                                                self.uninstall_error = Some(e);
                                            }
                                        }
                                    }
                                    if ui.add(secondary_button(copy.cancel_btn)).clicked() {
                                        ctx.send_viewport_cmd(ViewportCommand::Close);
                                    }
                                });
                            });
                        });
                    }
                    WizardStep::UninstallDone => {
                        ui.add_space(16.0);
                        card_frame().show(ui, |ui| {
                            ui.set_width(ui.available_width());
                            ui.label(
                                RichText::new(format!("✓  {}", copy.uninstall_done))
                                    .size(14.5)
                                    .strong()
                                    .color(TEXT_PRIMARY),
                            );
                            if !self.purge_user_data {
                                ui.add_space(6.0);
                                ui.label(
                                    RichText::new(copy.uninstall_keep_data)
                                        .size(12.0)
                                        .color(TEXT_MUTED),
                                );
                            }
                        });
                        ui.with_layout(Layout::bottom_up(Align::Min), |ui| {
                            ui.with_layout(Layout::right_to_left(Align::Center), |ui| {
                                if ui.add(primary_button(copy.close_btn)).clicked() {
                                    ctx.send_viewport_cmd(ViewportCommand::Close);
                                }
                            });
                        });
                    }
                }
            });
    }
}

fn card_frame() -> Frame {
    Frame::new()
        .fill(SURFACE)
        .stroke(Stroke::new(1.0, BORDER))
        .corner_radius(CornerRadius::same(10))
        .inner_margin(Margin::same(16))
}

fn primary_button(label: &str) -> Button<'_> {
    Button::new(RichText::new(label).size(12.5).strong().color(BG))
        .fill(TEXT_PRIMARY)
        .stroke(Stroke::new(1.0, TEXT_PRIMARY))
        .corner_radius(CornerRadius::same(8))
        .min_size(Vec2::new(112.0, 34.0))
}

fn secondary_button(label: &str) -> Button<'_> {
    Button::new(RichText::new(label).size(12.0).color(TEXT_PRIMARY))
        .fill(SURFACE_2)
        .stroke(Stroke::new(1.0, BORDER_HOVER))
        .corner_radius(CornerRadius::same(8))
        .min_size(Vec2::new(78.0, 34.0))
}

fn lang_pill(label: &str, active: bool) -> Button<'_> {
    Button::new(
        RichText::new(label)
            .size(10.5)
            .color(if active { BG } else { TEXT_MUTED }),
    )
    .fill(if active { TEXT_PRIMARY } else { SURFACE_2 })
    .stroke(Stroke::new(
        1.0,
        if active { TEXT_PRIMARY } else { BORDER_HOVER },
    ))
    .corner_radius(CornerRadius::same(6))
    .min_size(Vec2::new(30.0, 22.0))
}

fn apply_obsidian_theme(ctx: &egui::Context) {
    let mut visuals = egui::Visuals::dark();
    visuals.panel_fill = BG;
    visuals.window_fill = SURFACE;
    visuals.extreme_bg_color = SURFACE_2;
    visuals.override_text_color = Some(TEXT_PRIMARY);
    visuals.selection.bg_fill = Color32::from_rgb(0x27, 0x27, 0x2A);
    visuals.selection.stroke = Stroke::new(1.0, TEXT_PRIMARY);
    visuals.widgets.noninteractive.bg_fill = SURFACE;
    visuals.widgets.noninteractive.bg_stroke = Stroke::new(1.0, BORDER);
    visuals.widgets.inactive.bg_fill = SURFACE_2;
    visuals.widgets.inactive.bg_stroke = Stroke::new(1.0, BORDER_HOVER);
    visuals.widgets.hovered.bg_fill = Color32::from_rgb(0x27, 0x27, 0x2A);
    visuals.widgets.hovered.bg_stroke = Stroke::new(1.0, TEXT_MUTED);
    visuals.widgets.active.bg_fill = TEXT_PRIMARY;
    visuals.widgets.active.fg_stroke = Stroke::new(1.0, BG);
    ctx.set_visuals(visuals);
}

fn load_icon_data() -> Option<egui::IconData> {
    let img = image::load_from_memory(ICON_256_PNG).ok()?.to_rgba8();
    let (width, height) = img.dimensions();
    Some(egui::IconData {
        rgba: img.into_raw(),
        width,
        height,
    })
}

fn load_logo_texture(ctx: &egui::Context) -> Option<TextureHandle> {
    let img = image::load_from_memory(ICON_256_PNG).ok()?.to_rgba8();
    let size = [img.width() as usize, img.height() as usize];
    let color = ColorImage::from_rgba_unmultiplied(size, img.as_raw());
    Some(ctx.load_texture("nebula-logo", color, TextureOptions::LINEAR))
}

pub fn run_linux_gui(uninstall_mode: bool, preview_mode: bool) -> Result<(), eframe::Error> {
    let mut viewport = ViewportBuilder::default()
        .with_title(if uninstall_mode {
            "Nebula Launcher — Uninstall"
        } else {
            "Nebula Launcher Setup"
        })
        .with_inner_size([520.0, 410.0])
        .with_min_inner_size([480.0, 390.0])
        .with_resizable(false);
    if let Some(icon) = load_icon_data() {
        viewport = viewport.with_icon(icon);
    }

    let options = eframe::NativeOptions {
        viewport,
        renderer: eframe::Renderer::Glow,
        ..Default::default()
    };

    eframe::run_native(
        "Nebula Launcher Setup",
        options,
        Box::new(move |cc| Ok(Box::new(LinuxWizardApp::new(cc, uninstall_mode, preview_mode)))),
    )
}
