# Stop uvicorn (or anything) listening on 8765, then start the API with --reload.
Set-Location $PSScriptRoot
Get-NetTCPConnection -LocalPort 8765 -State Listen -ErrorAction SilentlyContinue |
    ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }
& .\.venv\Scripts\uvicorn.exe app.main:app --reload --host 127.0.0.1 --port 8765
