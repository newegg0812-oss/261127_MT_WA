"""
대한민국 철도 실시간 시각화 및 연속 열차 시뮬레이션 Flask 웹 애플리케이션
"""

from __future__ import annotations

import os
import sys

from flask import Flask, Response, jsonify, render_template, request

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
if BASE_DIR not in sys.path:
    sys.path.insert(0, BASE_DIR)

from railway_service import build_folium_html, get_map_payload

app = Flask(
    __name__,
    template_folder=os.path.join(BASE_DIR, "templates"),
    static_folder=os.path.join(BASE_DIR, "static"),
)


def _parse_trains_per_line() -> int:
    raw = request.args.get("trains_per_line", "2")
    try:
        value = int(raw)
    except ValueError:
        value = 2
    return max(1, min(5, value))


@app.route("/")
def index() -> str:
    """반응형 철도 시뮬레이션 대시보드 메인 페이지."""
    trains_per_line = _parse_trains_per_line()
    initial_data = get_map_payload(trains_per_line=trains_per_line)
    return render_template(
        "index.html",
        initial_data=initial_data,
        trains_per_line=trains_per_line,
    )


@app.route("/api/map-data")
def api_map_data() -> Response:
    """철도 노선, 5km 영향권 GeoJSON, 열차 시뮬레이션 초기 상태 JSON API."""
    trains_per_line = _parse_trains_per_line()
    return jsonify(get_map_payload(trains_per_line=trains_per_line))


@app.route("/export-html")
def export_html() -> Response:
    """Folium 기반 단독 실행용 HTML 파일 다운로드."""
    trains_per_line = _parse_trains_per_line()
    html = build_folium_html(trains_per_line=trains_per_line)
    return Response(
        html,
        mimetype="text/html; charset=utf-8",
        headers={
            "Content-Disposition": 'attachment; filename="korea_railway_simulation.html"'
        },
    )


if __name__ == "__main__":
    port = int(os.environ.get("PORT", "5000"))
    app.run(host="0.0.0.0", port=port, debug=True)
