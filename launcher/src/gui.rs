// SPDX-License-Identifier: LicenseRef-MITNC-1.1
// Rights-Reserved: TDM reserved under EU 2019/790 Art. 4(3), subject to LICENSE
use std::{
    cell::RefCell, env, fs, os::windows::process::CommandExt, path::PathBuf, process::Command,
    rc::Rc,
};

use native_windows_gui as nwg;

use crate::server::Service;

const GUIDE_IMAGE: &[u8] = include_bytes!("../../CS2SSFrontend/public/assets/steam-id-guide.png");
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

struct Paths {
    directory: PathBuf,
    config: PathBuf,
    database: PathBuf,
}

fn paths() -> Result<Paths, String> {
    let profile = env::var_os("USERPROFILE").ok_or("无法获取 %USERPROFILE%")?;
    let directory = PathBuf::from(profile).join("Documents").join("CS2SS");
    let config = directory.join("config.json");
    let database = env::var_os("TELEMETRY_DB_PATH")
        .map(PathBuf::from)
        .unwrap_or_else(|| directory.join("telemetry.db"));
    Ok(Paths {
        directory,
        config,
        database,
    })
}

fn open_browser(url: &str) -> Result<(), String> {
    Command::new("cmd.exe")
        .args(["/C", "start", "", url])
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .map(|_| ())
        .map_err(|error| format!("无法打开浏览器：{error}"))
}

pub fn run() -> Result<(), String> {
    nwg::init().map_err(|error| error.to_string())?;
    nwg::Font::set_global_family("Microsoft YaHei UI").map_err(|error| error.to_string())?;
    let paths = Rc::new(paths()?);
    let configured = paths.config.is_file();

    let mut window = nwg::Window::default();
    let mut title = nwg::Label::default();
    let mut status = nwg::Label::default();
    let mut path_label = nwg::Label::default();
    let mut start_stop = nwg::Button::default();
    let mut open = nwg::Button::default();
    let mut guide_title = nwg::Label::default();
    let mut guide_text = nwg::Label::default();
    let mut guide_image = nwg::ImageFrame::default();
    let mut input_label = nwg::Label::default();
    let mut steam_input = nwg::TextInput::default();
    let mut save = nwg::Button::default();
    let mut title_font = nwg::Font::default();
    let mut guide_font = nwg::Font::default();

    nwg::Window::builder()
        .size((680, if configured { 310 } else { 700 }))
        .center(true)
        .title("CS2 Self-Stat")
        .build(&mut window)
        .map_err(|error| error.to_string())?;
    nwg::Label::builder()
        .text("CS2 Self-Stat 本地统计服务")
        .position((24, 20))
        .size((620, 42))
        .parent(&window)
        .build(&mut title)
        .map_err(|error| error.to_string())?;
    nwg::Font::builder()
        .size(22)
        .weight(700)
        .family("Microsoft YaHei UI")
        .build(&mut title_font)
        .map_err(|error| error.to_string())?;
    title.set_font(Some(&title_font));
    nwg::Label::builder()
        .text("服务状态：已停止")
        .position((24, 78))
        .size((620, 34))
        .parent(&window)
        .build(&mut status)
        .map_err(|error| error.to_string())?;
    nwg::Label::builder()
        .text(&format!("数据目录：{}", paths.directory.display()))
        .position((24, 122))
        .size((620, 56))
        .parent(&window)
        .build(&mut path_label)
        .map_err(|error| error.to_string())?;
    nwg::Button::builder()
        .text("启动服务")
        .position((24, 195))
        .size((130, 46))
        .parent(&window)
        .enabled(configured)
        .build(&mut start_stop)
        .map_err(|error| error.to_string())?;
    nwg::Button::builder()
        .text("打开统计页面")
        .position((170, 195))
        .size((150, 46))
        .parent(&window)
        .enabled(false)
        .build(&mut open)
        .map_err(|error| error.to_string())?;

    let decoder = nwg::ImageDecoder::new().map_err(|error| error.to_string())?;
    let bitmap = decoder
        .from_stream(GUIDE_IMAGE)
        .map_err(|error| error.to_string())?
        .frame(0)
        .map_err(|error| error.to_string())?
        .as_bitmap()
        .map_err(|error| error.to_string())?;
    nwg::Label::builder()
        .text("SteamID 的获取方式")
        .position((24, 275))
        .size((620, 38))
        .parent(&window)
        .build(&mut guide_title)
        .map_err(|error| error.to_string())?;
    nwg::Font::builder()
        .size(16)
        .weight(700)
        .family("Microsoft YaHei UI")
        .build(&mut guide_font)
        .map_err(|error| error.to_string())?;
    guide_title.set_font(Some(&guide_font));
    nwg::Label::builder()
        .text("打开 Steam，点击首页蓝色的用户名，用户名下方链接中最后一串数字就是你的 ID。")
        .position((24, 322))
        .size((620, 62))
        .parent(&window)
        .build(&mut guide_text)
        .map_err(|error| error.to_string())?;
    nwg::ImageFrame::builder()
        .bitmap(Some(&bitmap))
        .position((24, 398))
        .size((609, 180))
        .parent(&window)
        .build(&mut guide_image)
        .map_err(|error| error.to_string())?;
    nwg::Label::builder()
        .text("SteamID64：")
        .position((24, 608))
        .size((90, 38))
        .parent(&window)
        .build(&mut input_label)
        .map_err(|error| error.to_string())?;
    nwg::TextInput::builder()
        .position((115, 603))
        .size((280, 40))
        .parent(&window)
        .build(&mut steam_input)
        .map_err(|error| error.to_string())?;
    nwg::Button::builder()
        .text("保存配置")
        .position((410, 600))
        .size((120, 44))
        .parent(&window)
        .build(&mut save)
        .map_err(|error| error.to_string())?;
    guide_title.set_visible(!configured);
    guide_text.set_visible(!configured);
    guide_image.set_visible(!configured);
    input_label.set_visible(!configured);
    steam_input.set_visible(!configured);
    save.set_visible(!configured);

    let service = Rc::new(RefCell::new(None::<Service>));
    let service_events = Rc::clone(&service);
    let paths_events = Rc::clone(&paths);
    let window_handle = window.handle;
    let event_root = window.handle;
    let start_handle = start_stop.handle;
    let open_handle = open.handle;
    let save_handle = save.handle;
    let handler = nwg::full_bind_event_handler(&event_root, move |event, _, handle| match event {
        nwg::Event::OnButtonClick if handle == start_handle => {
            let mut current = service_events.borrow_mut();
            if current.is_some() {
                current.take();
                status.set_text("服务状态：已停止");
                start_stop.set_text("启动服务");
                open.set_enabled(false);
            } else {
                match Service::start(paths_events.database.clone(), paths_events.config.clone()) {
                    Ok(started) => {
                        status.set_text(&format!("服务状态：运行中 ({})", started.url));
                        start_stop.set_text("停止服务");
                        open.set_enabled(true);
                        *current = Some(started);
                    }
                    Err(error) => {
                        nwg::error_message("无法启动服务", &error);
                    }
                }
            }
        }
        nwg::Event::OnButtonClick if handle == open_handle => {
            if let Some(current) = service_events.borrow().as_ref()
                && let Err(error) = open_browser(&current.url)
            {
                nwg::error_message("无法打开页面", &error);
            }
        }
        nwg::Event::OnButtonClick if handle == save_handle => {
            let steam_id = steam_input.text().trim().to_string();
            if steam_id.len() != 17 || !steam_id.chars().all(|character| character.is_ascii_digit())
            {
                nwg::error_message("SteamID 格式错误", "请输入 17 位数字格式的 SteamID64。");
                return;
            }
            let config = format!("{{\n  \"steamId\": \"{steam_id}\"\n}}\n");
            let result = fs::create_dir_all(&paths_events.directory)
                .and_then(|_| fs::write(&paths_events.config, config));
            match result {
                Ok(()) => {
                    guide_title.set_visible(false);
                    guide_text.set_visible(false);
                    guide_image.set_visible(false);
                    input_label.set_visible(false);
                    steam_input.set_visible(false);
                    save.set_visible(false);
                    start_stop.set_enabled(true);
                    window.set_size(680, 310);
                    nwg::simple_message(
                        "配置已保存",
                        &format!("已创建 {}", paths_events.config.display()),
                    );
                }
                Err(error) => {
                    nwg::error_message("无法保存配置", &error.to_string());
                }
            }
        }
        nwg::Event::OnWindowClose if handle == window_handle => {
            service_events.borrow_mut().take();
            nwg::stop_thread_dispatch();
        }
        _ => {}
    });

    nwg::dispatch_thread_events();
    nwg::unbind_event_handler(&handler);
    drop(bitmap);
    Ok(())
}
