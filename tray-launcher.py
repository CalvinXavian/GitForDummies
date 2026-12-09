import os
import sys
import time
import socket
import subprocess
import webbrowser
import urllib.request

# Optional tray dependencies: pystray + pillow
try:
    import pystray
    from PIL import Image, ImageDraw
    HAS_TRAY = True
except ImportError:
    HAS_TRAY = False

PORT = 3005
APP_URL = f"http://localhost:{PORT}"
APP_DIR = os.path.dirname(os.path.abspath(__file__))
SERVER_SCRIPT = os.path.join(APP_DIR, "server.js")

server_proc = None
started_by_us = False


def is_port_open(port=PORT):
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.settimeout(0.4)
        return s.connect_ex(("127.0.0.1", port)) == 0


def start_server():
    global server_proc, started_by_us
    if is_port_open(PORT):
        print(f"Git Visual Flow already running at {APP_URL}")
        return

    creation_flags = subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
    server_proc = subprocess.Popen(
        ["node", SERVER_SCRIPT],
        cwd=APP_DIR,
        creationflags=creation_flags
    )
    started_by_us = True

    for _ in range(30):
        if is_port_open(PORT):
            break
        time.sleep(0.2)


def stop_server():
    global server_proc
    if server_proc and server_proc.poll() is None:
        if os.name == "nt":
            subprocess.run(
                ["taskkill", "/F", "/T", "/PID", str(server_proc.pid)],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                creationflags=subprocess.CREATE_NO_WINDOW
            )
        else:
            server_proc.terminate()
            try:
                server_proc.wait(timeout=3)
            except subprocess.TimeoutExpired:
                server_proc.kill()
    server_proc = None


def open_ui(icon=None, item=None):
    if not is_port_open(PORT):
        start_server()
    webbrowser.open(APP_URL)


def create_tray_icon():
    img = Image.new("RGB", (64, 64), "#0f172a")
    draw = ImageDraw.Draw(img)
    draw.rounded_rectangle((6, 6, 58, 58), radius=12, fill="#3b82f6")
    draw.ellipse((18, 18, 30, 30), fill="#ffffff")
    draw.ellipse((34, 34, 46, 46), fill="#10b981")
    draw.line((24, 24, 40, 40), fill="#ffffff", width=4)
    return img


def on_quit(icon, item):
    stop_server()
    icon.stop()


def main():
    start_server()
    webbrowser.open(APP_URL)

    if HAS_TRAY:
        menu = pystray.Menu(
            pystray.MenuItem("Open Git Visual Flow", open_ui, default=True),
            pystray.MenuItem("Quit & Stop Server", on_quit)
        )
        icon = pystray.Icon("GitVisualFlow", create_tray_icon(), "Git Visual Flow", menu)
        try:
            icon.run()
        finally:
            stop_server()
    else:
        print(f"Git Visual Flow running at {APP_URL}")
        print("Press Ctrl+C to quit and stop server.js...")
        try:
            while True:
                time.sleep(1)
        except KeyboardInterrupt:
            pass
        finally:
            stop_server()


if __name__ == "__main__":
    try:
        main()
    finally:
        stop_server()