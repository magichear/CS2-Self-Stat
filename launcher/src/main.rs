// SPDX-License-Identifier: LicenseRef-MITNC-1.1
// Rights-Reserved: TDM reserved under EU 2019/790 Art. 4(3), subject to LICENSE
#![cfg_attr(windows, windows_subsystem = "windows")]

#[cfg(not(windows))]
fn main() {
    eprintln!("CS2SS Launcher only supports Windows.");
}

#[cfg(windows)]
mod api;
#[cfg(windows)]
mod gui;
#[cfg(windows)]
mod server;

#[cfg(windows)]
fn main() {
    if let Err(error) = gui::run() {
        native_windows_gui::fatal_message("CS2 Self-Stat", &error);
    }
}
