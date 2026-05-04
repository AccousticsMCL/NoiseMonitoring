"""Launch the FastAPI backend and open the app in a browser.

Intended use: after you've built the frontend (``npm run build`` in
``frontend/``) and configured ``backend/.env`` with your Supabase credentials,
double-click this file (or ``python launcher.py``) to start the app.

If the frontend hasn't been built yet, this will still start the API on
http://127.0.0.1:8765 and you can run the Vite dev server separately with
``npm run dev`` from the ``frontend/`` directory.
"""

from __future__ import annotations

import os
import sys
import threading
import time
import webbrowser
from pathlib import Path


def main() -> None:
    root = Path(__file__).resolve().parent
    backend = root / "backend"
    os.chdir(backend)
    if str(backend) not in sys.path:
        sys.path.insert(0, str(backend))

    from app.core.config import get_settings  # noqa: PLC0415

    settings = get_settings()
    url = f"http://{settings.app_host}:{settings.app_port}"

    def open_browser() -> None:
        time.sleep(1.5)
        webbrowser.open(url)

    threading.Thread(target=open_browser, daemon=True).start()

    import uvicorn  # noqa: PLC0415

    uvicorn.run(
        "app.main:app",
        host=settings.app_host,
        port=settings.app_port,
        reload=False,
    )


if __name__ == "__main__":
    main()
