"""
철도 노선, 5km 영향권 격자, 열차 더미데이터 및 Folium HTML 생성 모듈
"""

from __future__ import annotations

import json
import math
from typing import Any

import folium
from branca.element import Element, MacroElement, Template

# 철도 노선 더미데이터 (기초 코드 동일 좌표 유지)
RAILWAYS: dict[str, list[tuple[float, float]]] = {
    "경부선": [
        (37.5563, 126.9723),
        (37.2675, 127.0000),
        (36.9900, 127.0900),
        (36.3510, 127.3850),
        (35.8714, 128.6014),
        (35.1796, 129.0756),
    ],
    "호남선": [
        (36.3510, 127.3850),
        (35.8242, 127.1480),
        (35.1595, 126.8526),
        (34.8118, 126.3922),
    ],
    "중앙선": [
        (37.5563, 126.9723),
        (37.4890, 127.4900),
        (37.3370, 128.0020),
        (37.1640, 128.2090),
        (36.8050, 128.6240),
        (36.5680, 128.7290),
    ],
    "전라선": [
        (35.8714, 128.6014),
        (35.8242, 127.1480),
        (35.1595, 126.8526),
        (34.7604, 127.6622),
    ],
    "경전선": [
        (35.1796, 129.0756),
        (35.2270, 128.6811),
        (35.2280, 128.8890),
        (35.1595, 126.8526),
    ],
}

RAILWAY_COLORS: dict[str, str] = {
    "경부선": "#1E293B",
    "호남선": "#0F766E",
    "중앙선": "#4338CA",
    "전라선": "#7C2D12",
    "경전선": "#6D28D9",
}


def distance_to_segment(
    point: tuple[float, float],
    start: tuple[float, float],
    end: tuple[float, float],
) -> float:
    """지점과 선분(start-end) 사이의 최단 거리를 미터(m) 단위로 계산한다."""
    lat, lon = point
    lat1, lon1 = start
    lat2, lon2 = end

    mean_lat = math.radians((lat + lat1 + lat2) / 3.0)
    sx = 111320.0 * math.cos(mean_lat)
    sy = 110540.0

    px, py = lon * sx, lat * sy
    x1, y1 = lon1 * sx, lat1 * sy
    x2, y2 = lon2 * sx, lat2 * sy

    dx = x2 - x1
    dy = y2 - y1

    if dx == 0.0 and dy == 0.0:
        return math.hypot(px - x1, py - y1)

    t = ((px - x1) * dx + (py - y1) * dy) / (dx**2 + dy**2)
    t = max(0.0, min(1.0, t))

    nx = x1 + t * dx
    ny = y1 + t * dy
    return math.hypot(px - nx, py - ny)


def railway_distance(
    point: tuple[float, float],
    coords: list[tuple[float, float]],
) -> float:
    """지점과 철도 노선 전체 구간 사이의 최단 거리(m)를 반환한다."""
    return min(
        distance_to_segment(point, coords[i], coords[i + 1])
        for i in range(len(coords) - 1)
    )


def compute_bounds(padding: float = 0.08) -> dict[str, float]:
    """모든 노선 좌표를 포함하는 경계 좌표를 계산한다."""
    all_points = [p for route in RAILWAYS.values() for p in route]
    return {
        "min_lat": min(p[0] for p in all_points) - padding,
        "max_lat": max(p[0] for p in all_points) + padding,
        "min_lon": min(p[1] for p in all_points) - padding,
        "max_lon": max(p[1] for p in all_points) + padding,
    }


def _route_length_km(coords: list[tuple[float, float]]) -> float:
    """노선 전체 길이(km)를 근사 계산한다."""
    total_m = 0.0
    for i in range(len(coords) - 1):
        lat1, lon1 = coords[i]
        lat2, lon2 = coords[i + 1]
        mean_lat = math.radians((lat1 + lat2) / 2.0)
        dx = (lon2 - lon1) * 111320.0 * math.cos(mean_lat)
        dy = (lat2 - lat1) * 110540.0
        total_m += math.hypot(dx, dy)
    return round(total_m / 1000.0, 2)


def generate_buffer_geojson(
    grid_size: float = 0.015,
    radius_m: float = 5000.0,
) -> tuple[dict[str, Any], dict[str, int]]:
    """5km 철도 영향권 격자 GeoJSON과 통계를 생성한다."""
    bounds = compute_bounds(padding=0.08)
    min_lat = bounds["min_lat"]
    max_lat = bounds["max_lat"]
    min_lon = bounds["min_lon"]
    max_lon = bounds["max_lon"]

    features: list[dict[str, Any]] = []
    overlap_count = 0
    single_count = 0

    lat = min_lat
    while lat < max_lat:
        lon = min_lon
        while lon < max_lon:
            center = (lat + grid_size / 2.0, lon + grid_size / 2.0)
            count = 0
            for coords in RAILWAYS.values():
                if railway_distance(center, coords) <= radius_m:
                    count += 1

            if count > 0:
                is_overlap = count >= 2
                if is_overlap:
                    overlap_count += 1
                else:
                    single_count += 1

                color = "#F44336" if is_overlap else "#2196F3"
                features.append(
                    {
                        "type": "Feature",
                        "properties": {
                            "color": color,
                            "name": "중첩 지역" if is_overlap else "비중첩 지역",
                            "count": count,
                            "is_overlap": is_overlap,
                        },
                        "geometry": {
                            "type": "Polygon",
                            "coordinates": [
                                [
                                    [lon, lat],
                                    [lon + grid_size, lat],
                                    [lon + grid_size, lat + grid_size],
                                    [lon, lat + grid_size],
                                    [lon, lat],
                                ]
                            ],
                        },
                    }
                )
            lon += grid_size
        lat += grid_size

    geojson = {"type": "FeatureCollection", "features": features}
    grid_stats = {
        "total_cells": len(features),
        "overlap_cells": overlap_count,
        "single_cells": single_count,
    }
    return geojson, grid_stats


def generate_trains(trains_per_line: int = 2) -> list[dict[str, Any]]:
    """각 노선별로 연속 양방향 시뮬레이션이 가능한 열차 목록을 생성한다."""
    trains_per_line = max(1, min(5, trains_per_line))
    trains: list[dict[str, Any]] = []

    for line_idx, (name, coords) in enumerate(RAILWAYS.items()):
        for slot in range(trains_per_line):
            train_num = 101 + line_idx + (slot * 100)
            # 노선 상에 균등 간격 및 교차 방향으로 배치해 연속 교행 시뮬레이션 구성
            initial_ratio = (slot + 0.15) / trains_per_line
            direction = 1 if slot % 2 == 0 else -1
            speed_kmh = 260 + ((line_idx * 13 + slot * 17) % 45)
            trains.append(
                {
                    "id": f"KTX-{train_num}",
                    "railway": name,
                    "coords": [list(p) for p in coords],
                    "initial_ratio": round(initial_ratio, 4),
                    "direction": direction,
                    "speed_kmh": speed_kmh,
                }
            )
    return trains


# 앱 기동 시 격자 계산을 한 번 캐싱해 API 응답 속도를 높인다.
_CACHED_GEOJSON, _CACHED_GRID_STATS = generate_buffer_geojson()


def get_map_payload(trains_per_line: int = 2) -> dict[str, Any]:
    """프론트엔드 웹앱에 전달할 전체 지도/노선/영향권/열차 데이터를 반환한다."""
    bounds = compute_bounds(padding=0.08)
    railways_payload = [
        {
            "name": name,
            "coords": [list(p) for p in coords],
            "color": RAILWAY_COLORS.get(name, "#333333"),
            "length_km": _route_length_km(coords),
            "node_count": len(coords),
        }
        for name, coords in RAILWAYS.items()
    ]
    trains = generate_trains(trains_per_line=trains_per_line)

    return {
        "center": [36.3, 127.8],
        "zoom": 7,
        "bounds": [
            [bounds["min_lat"], bounds["min_lon"]],
            [bounds["max_lat"], bounds["max_lon"]],
        ],
        "railways": railways_payload,
        "buffer_geojson": _CACHED_GEOJSON,
        "trains": trains,
        "stats": {
            "railway_count": len(RAILWAYS),
            "train_count": len(trains),
            **_CACHED_GRID_STATS,
        },
    }


def build_folium_html(trains_per_line: int = 2) -> str:
    """원본 Folium 기반 단일 HTML(연속 애니메이션 업그레이드 포함)을 생성한다."""
    bounds = compute_bounds(padding=0.08)

    m = folium.Map(
        location=[36.3, 127.8],
        zoom_start=7,
        width="100%",
        height="100vh",
        tiles=None,
        control_scale=True,
    )

    folium.TileLayer(
        tiles="OpenStreetMap",
        name="기본 지도",
        control=True,
    ).add_to(m)

    for name, coords in RAILWAYS.items():
        folium.PolyLine(
            coords,
            color="#333333",
            weight=4,
            opacity=1,
            tooltip=name,
        ).add_to(m)

    folium.GeoJson(
        _CACHED_GEOJSON,
        name="철도 5km 영향권",
        style_function=lambda f: {
            "color": f["properties"]["color"],
            "fillColor": f["properties"]["color"],
            "fillOpacity": 0.35,
            "weight": 0,
        },
        tooltip=folium.GeoJsonTooltip(
            fields=["name", "count"],
            aliases=["구분:", "중첩 철도 수:"],
        ),
    ).add_to(m)

    trains = generate_trains(trains_per_line=trains_per_line)
    train_json = json.dumps(trains, ensure_ascii=False)

    animation = MacroElement()
    animation._template = Template(
        """
{% macro script(this, kwargs) %}
var trainData = {{ this.train_json | safe }};
var mapRef = {{ this._parent.get_name() }};

function segDistMeters(a, b) {
    var meanLat = ((a[0] + b[0]) / 2) * Math.PI / 180;
    var dx = (b[1] - a[1]) * 111320 * Math.cos(meanLat);
    var dy = (b[0] - a[0]) * 110540;
    return Math.hypot(dx, dy);
}

var simTrains = trainData.map(function(train) {
    var path = train.coords;
    var cumDist = [0];
    for (var i = 0; i < path.length - 1; i++) {
        cumDist.push(cumDist[i] + segDistMeters(path[i], path[i + 1]));
    }
    var totalDist = cumDist[cumDist.length - 1];
    var dist = totalDist * (train.initial_ratio || 0);

    var marker = L.circleMarker(path[0], {
        radius: 8,
        color: "white",
        weight: 2,
        fillColor: "#FF9800",
        fillOpacity: 1
    }).addTo(mapRef);

    marker.bindPopup(
        "<b>열차번호:</b> " + train.id +
        "<br><b>노선:</b> " + train.railway +
        "<br><b>상태:</b> 연속 운행 중"
    );

    return {
        meta: train,
        path: path,
        cumDist: cumDist,
        totalDist: totalDist,
        dist: dist,
        direction: train.direction || 1,
        speedMps: (train.speed_kmh * 1000 / 3600) * 60,
        marker: marker
    };
});

var lastTs = performance.now();
function step(now) {
    var dt = Math.min(0.1, (now - lastTs) / 1000);
    lastTs = now;

    simTrains.forEach(function(t) {
        t.dist += t.direction * t.speedMps * dt;
        if (t.dist >= t.totalDist) {
            t.dist = t.totalDist - (t.dist - t.totalDist);
            t.direction = -1;
        } else if (t.dist <= 0) {
            t.dist = -t.dist;
            t.direction = 1;
        }

        for (var i = 0; i < t.cumDist.length - 1; i++) {
            if (t.dist >= t.cumDist[i] && t.dist <= t.cumDist[i + 1]) {
                var segLen = t.cumDist[i + 1] - t.cumDist[i] || 1;
                var r = (t.dist - t.cumDist[i]) / segLen;
                var lat = t.path[i][0] + (t.path[i + 1][0] - t.path[i][0]) * r;
                var lon = t.path[i][1] + (t.path[i + 1][1] - t.path[i][1]) * r;
                t.marker.setLatLng([lat, lon]);
                break;
            }
        }
    });

    requestAnimationFrame(step);
}
requestAnimationFrame(step);
{% endmacro %}
"""
    )
    animation.train_json = train_json
    m.add_child(animation)

    legend = """
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<div style="
position:fixed;
bottom:20px;
left:20px;
z-index:9999;
background:rgba(255,255,255,0.95);
padding:12px 14px;
border:1px solid #cbd5e1;
border-radius:10px;
max-width:220px;
font-family:sans-serif;
font-size:13px;
box-shadow:0 4px 12px rgba(0,0,0,0.15);
">
<b style="font-size:15px;">철도 영향권 범례</b>
<hr style="margin:8px 0;">
<div><span style="color:#2196F3;">■</span> 비중첩 지역 (5km)</div>
<div><span style="color:#F44336;">■</span> 중첩 지역 (5km)</div>
<div><span style="color:#333333;">━</span> 철도 노선</div>
<div><span style="color:#FF9800;">●</span> 운행 중인 열차</div>
<hr style="margin:8px 0;">
<small>
※ 철도 중심선 기준 5km<br>
※ 격자 단위 근사 분석<br>
※ 철도 및 열차는 더미데이터
</small>
</div>
"""
    m.get_root().html.add_child(Element(legend))
    folium.LayerControl(collapsed=True).add_to(m)
    m.fit_bounds(
        [
            [bounds["min_lat"], bounds["min_lon"]],
            [bounds["max_lat"], bounds["max_lon"]],
        ]
    )

    return m.get_root().render()
