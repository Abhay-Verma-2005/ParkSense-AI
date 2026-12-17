#!/usr/bin/env bash
# Run the API (http://localhost:5000, Swagger at /swagger in Development)
set -euo pipefail
cd "$(dirname "$0")/.."
dotnet run --project src/Application
