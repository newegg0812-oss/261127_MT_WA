(function () {
    "use strict";

    const initialDataEl = document.getElementById("initial-map-data");
    if (!initialDataEl) return;

    let appData = JSON.parse(initialDataEl.textContent);

    // DOM 참조
    const appShell = document.querySelector(".app-shell");
    const sidebarToggleBtn = document.getElementById("sidebarToggleBtn");
    const sidebarBackdrop = document.getElementById("sidebarBackdrop");
    const playPauseBtn = document.getElementById("playPauseBtn");
    const quickPlayPauseBtn = document.getElementById("quickPlayPauseBtn");
    const resetSimBtn = document.getElementById("resetSimBtn");
    const fitBoundsBtn = document.getElementById("fitBoundsBtn");
    const simStatusBadge = document.getElementById("simStatusBadge");
    const speedValueLabel = document.getElementById("speedValueLabel");
    const speedButtons = document.querySelectorAll(".seg-btn[data-speed]");
    const densitySelect = document.getElementById("densitySelect");
    const densityLabel = document.getElementById("densityLabel");
    const exportFoliumLink = document.getElementById("exportFoliumLink");

    const layerBaseMapCheckbox = document.getElementById("layerBaseMap");
    const layerRailwaysCheckbox = document.getElementById("layerRailways");
    const layerBufferCheckbox = document.getElementById("layerBuffer");
    const layerOverlapOnlyCheckbox = document.getElementById("layerOverlapOnly");
    const layerTrainsCheckbox = document.getElementById("layerTrains");
    const layerTrailsCheckbox = document.getElementById("layerTrails");

    const routeListEl = document.getElementById("routeList");
    const clearRouteFilterBtn = document.getElementById("clearRouteFilterBtn");
    const trainListEl = document.getElementById("trainList");
    const followBadge = document.getElementById("followBadge");

    const statRailwaysEl = document.getElementById("statRailways");
    const statTrainsEl = document.getElementById("statTrains");
    const statGridTotalEl = document.getElementById("statGridTotal");
    const statGridOverlapEl = document.getElementById("statGridOverlap");
    const hudClockEl = document.getElementById("hudClock");
    const hudActiveTrainsEl = document.getElementById("hudActiveTrains");

    const mapLegend = document.getElementById("mapLegend");
    const legendToggleBtn = document.getElementById("legendToggleBtn");

    // 지도 초기화
    const map = L.map("map", {
        center: appData.center,
        zoom: appData.zoom,
        zoomControl: true,
    });

    L.control.scale({ metric: true, imperial: false }).addTo(map);

    const baseTileLayer = L.tileLayer(
        "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
        {
            attribution: "&copy; OpenStreetMap contributors",
            maxZoom: 18,
        }
    ).addTo(map);

    const bufferLayerGroup = L.layerGroup().addTo(map);
    const railwayLayerGroup = L.layerGroup().addTo(map);
    const trailLayerGroup = L.layerGroup().addTo(map);
    const trainLayerGroup = L.layerGroup().addTo(map);

    // 시뮬레이션 상태
    let isRunning = true;
    let simSpeedFactor = 60;
    let simElapsedSec = 0;
    let selectedRoute = null;
    let followTrainId = null;
    let simTrains = [];
    let trainCardDomMap = new Map();
    let lastUiSyncTime = 0;
    let lastTrailSampleTime = 0;

    // 거리 계산 (평면 근사 미터)
    function segmentDistanceMeters(a, b) {
        const meanLatRad = (((a[0] + b[0]) / 2) * Math.PI) / 180;
        const dx = (b[1] - a[1]) * 111320 * Math.cos(meanLatRad);
        const dy = (b[0] - a[0]) * 110540;
        return Math.hypot(dx, dy);
    }

    function createTrainIcon(isFollowing) {
        const coreClass = isFollowing ? "train-core is-following" : "train-core";
        return L.divIcon({
            className: "train-marker-wrapper",
            html:
                '<div class="train-dot-shell">' +
                '<span class="train-halo"></span>' +
                '<span class="' +
                coreClass +
                '"></span>' +
                "</div>",
            iconSize: [22, 22],
            iconAnchor: [11, 11],
        });
    }

    function formatPopupHtml(train) {
        const dirText = train.direction === 1 ? "하행 (정방향 →)" : "상행 (역방향 ←)";
        const pct = Math.round((train.distMeters / train.totalDistMeters) * 100);
        const statusText = isRunning ? "연속 운행 중" : "일시정지";
        return (
            '<div style="min-width:170px;line-height:1.5;">' +
            "<b>열차번호:</b> " +
            train.id +
            "<br><b>노선:</b> " +
            train.railway +
            "<br><b>진행 방향:</b> " +
            dirText +
            "<br><b>운행 속도:</b> " +
            train.speedKmh +
            " km/h" +
            "<br><b>구간 진행률:</b> " +
            pct +
            "%" +
            "<br><b>좌표:</b> " +
            train.lat.toFixed(4) +
            ", " +
            train.lon.toFixed(4) +
            "<br><b>상태:</b> " +
            statusText +
            "</div>"
        );
    }

    function interpolatePosition(train) {
        const { cumDist, path, distMeters } = train;
        for (let i = 0; i < cumDist.length - 1; i++) {
            if (distMeters >= cumDist[i] && distMeters <= cumDist[i + 1]) {
                const segLen = cumDist[i + 1] - cumDist[i] || 1;
                const r = (distMeters - cumDist[i]) / segLen;
                return [
                    path[i][0] + (path[i + 1][0] - path[i][0]) * r,
                    path[i][1] + (path[i + 1][1] - path[i][1]) * r,
                ];
            }
        }
        const last = path[path.length - 1];
        return [last[0], last[1]];
    }

    // 5km 영향권 GeoJSON 렌더링
    function renderBufferLayer() {
        bufferLayerGroup.clearLayers();
        if (!layerBufferCheckbox.checked) return;

        const overlapOnly = layerOverlapOnlyCheckbox.checked;
        const geoLayer = L.geoJSON(appData.buffer_geojson, {
            filter: function (feature) {
                if (overlapOnly) {
                    return Boolean(feature.properties && feature.properties.is_overlap);
                }
                return true;
            },
            style: function (feature) {
                const color = feature.properties.color;
                return {
                    color: color,
                    fillColor: color,
                    fillOpacity: overlapOnly ? 0.5 : 0.35,
                    weight: 0,
                };
            },
            onEachFeature: function (feature, layer) {
                const props = feature.properties || {};
                layer.bindTooltip(
                    "<b>구분:</b> " +
                        (props.name || "-") +
                        "<br><b>중첩 철도 수:</b> " +
                        (props.count || 0) +
                        "개",
                    { sticky: true }
                );
            },
        });
        bufferLayerGroup.addLayer(geoLayer);
    }

    // 철도 노선 렌더링
    function renderRailwayLayer() {
        railwayLayerGroup.clearLayers();
        if (!layerRailwaysCheckbox.checked) return;

        appData.railways.forEach(function (route) {
            const isSelected = selectedRoute === route.name;
            const isDimmed = selectedRoute !== null && !isSelected;

            const line = L.polyline(route.coords, {
                color: isSelected ? "#ea580c" : "#333333",
                weight: isSelected ? 6 : 4,
                opacity: isDimmed ? 0.25 : 0.95,
            });

            line.bindTooltip(
                "<b>" + route.name + "</b> · 약 " + route.length_km + " km",
                { sticky: true }
            );

            line.on("click", function () {
                selectRoute(selectedRoute === route.name ? null : route.name);
            });

            railwayLayerGroup.addLayer(line);
        });
    }

    // 열차 플릿 빌드
    function initTrains(trainsPayload) {
        trainLayerGroup.clearLayers();
        trailLayerGroup.clearLayers();
        simTrains = [];

        trainsPayload.forEach(function (item) {
            const path = item.coords;
            const cumDist = [0];
            for (let i = 0; i < path.length - 1; i++) {
                cumDist.push(cumDist[i] + segmentDistanceMeters(path[i], path[i + 1]));
            }
            const totalDistMeters = cumDist[cumDist.length - 1] || 1;
            const initialDist = totalDistMeters * (item.initial_ratio || 0);

            const trainObj = {
                id: item.id,
                railway: item.railway,
                path: path,
                cumDist: cumDist,
                totalDistMeters: totalDistMeters,
                initialRatio: item.initial_ratio || 0,
                initialDirection: item.direction || 1,
                distMeters: initialDist,
                direction: item.direction || 1,
                speedKmh: item.speed_kmh || 280,
                baseSpeedMps: ((item.speed_kmh || 280) * 1000) / 3600,
                lat: path[0][0],
                lon: path[0][1],
                trailPoints: [],
                marker: null,
                trailPolyline: null,
            };

            const [lat, lon] = interpolatePosition(trainObj);
            trainObj.lat = lat;
            trainObj.lon = lon;
            trainObj.trailPoints = [[lat, lon]];

            const marker = L.marker([lat, lon], {
                icon: createTrainIcon(followTrainId === trainObj.id),
                zIndexOffset: 500,
            });
            marker.bindPopup(formatPopupHtml(trainObj));
            marker.on("click", function () {
                setFollowTrain(trainObj.id, false);
            });

            const trailPolyline = L.polyline([[lat, lon]], {
                color: "#f97316",
                weight: 3,
                opacity: 0.65,
                dashArray: "4 6",
            });

            trainObj.marker = marker;
            trainObj.trailPolyline = trailPolyline;

            trainLayerGroup.addLayer(marker);
            trailLayerGroup.addLayer(trailPolyline);
            simTrains.push(trainObj);
        });

        applyRouteFilterToTrains();
        renderTrainList();
    }

    function applyRouteFilterToTrains() {
        simTrains.forEach(function (train) {
            const visibleByRoute = !selectedRoute || train.railway === selectedRoute;
            const showMarker = layerTrainsCheckbox.checked && visibleByRoute;
            const showTrail =
                layerTrainsCheckbox.checked && layerTrailsCheckbox.checked && visibleByRoute;

            if (showMarker) {
                if (!trainLayerGroup.hasLayer(train.marker)) {
                    trainLayerGroup.addLayer(train.marker);
                }
            } else if (trainLayerGroup.hasLayer(train.marker)) {
                trainLayerGroup.removeLayer(train.marker);
            }

            if (showTrail) {
                if (!trailLayerGroup.hasLayer(train.trailPolyline)) {
                    trailLayerGroup.addLayer(train.trailPolyline);
                }
            } else if (trailLayerGroup.hasLayer(train.trailPolyline)) {
                trailLayerGroup.removeLayer(train.trailPolyline);
            }
        });
    }

    // 사이드바 노선 목록 렌더링
    function renderRouteList() {
        routeListEl.innerHTML = "";
        appData.railways.forEach(function (route) {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "route-item" + (selectedRoute === route.name ? " active" : "");
            btn.innerHTML =
                '<span class="route-left">' +
                '<span class="route-swatch" style="background:' +
                route.color +
                '"></span>' +
                "<span>" +
                route.name +
                "</span>" +
                "</span>" +
                '<span class="route-meta">' +
                route.length_km +
                " km · 거점 " +
                route.node_count +
                "곳</span>";

            btn.addEventListener("click", function () {
                selectRoute(selectedRoute === route.name ? null : route.name);
                closeMobileSidebarIfNarrow();
            });
            routeListEl.appendChild(btn);
        });
    }

    function selectRoute(routeName) {
        selectedRoute = routeName;
        if (followTrainId) {
            const followed = simTrains.find(function (t) {
                return t.id === followTrainId;
            });
            if (followed && selectedRoute && followed.railway !== selectedRoute) {
                setFollowTrain(null, false);
            }
        }
        renderRouteList();
        renderRailwayLayer();
        applyRouteFilterToTrains();
        renderTrainList();

        if (routeName) {
            const target = appData.railways.find(function (r) {
                return r.name === routeName;
            });
            if (target) {
                map.fitBounds(L.latLngBounds(target.coords), { padding: [40, 40] });
            }
        }
    }

    // 사이드바 실시간 열차 목록 렌더링
    function renderTrainList() {
        trainListEl.innerHTML = "";
        trainCardDomMap.clear();

        const visibleTrains = simTrains.filter(function (t) {
            return !selectedRoute || t.railway === selectedRoute;
        });

        visibleTrains.forEach(function (train) {
            const card = document.createElement("button");
            card.type = "button";
            card.className =
                "train-card" + (followTrainId === train.id ? " following" : "");

            const pct = Math.round((train.distMeters / train.totalDistMeters) * 100);
            const dirLabel = train.direction === 1 ? "하행 →" : "← 상행";

            card.innerHTML =
                '<div class="train-card-top">' +
                '<span class="train-id">' +
                train.id +
                " · " +
                train.railway +
                "</span>" +
                '<span class="train-dir">' +
                dirLabel +
                "</span>" +
                "</div>" +
                '<div class="train-card-sub">' +
                "<span>" +
                train.speedKmh +
                " km/h</span>" +
                '<span class="train-pct">' +
                pct +
                "%</span>" +
                "</div>" +
                '<div class="progress-track"><div class="progress-fill" style="width:' +
                pct +
                '%"></div></div>';

            card.addEventListener("click", function () {
                const nextFollow = followTrainId === train.id ? null : train.id;
                setFollowTrain(nextFollow, true);
                closeMobileSidebarIfNarrow();
            });

            trainListEl.appendChild(card);
            trainCardDomMap.set(train.id, {
                card: card,
                dirEl: card.querySelector(".train-dir"),
                pctEl: card.querySelector(".train-pct"),
                fillEl: card.querySelector(".progress-fill"),
            });
        });
    }

    function setFollowTrain(trainId, openPopup) {
        followTrainId = trainId;
        followBadge.classList.toggle("hidden", !followTrainId);

        simTrains.forEach(function (t) {
            const isTarget = t.id === followTrainId;
            t.marker.setIcon(createTrainIcon(isTarget));
            const dom = trainCardDomMap.get(t.id);
            if (dom) {
                dom.card.classList.toggle("following", isTarget);
            }
            if (isTarget) {
                map.flyTo([t.lat, t.lon], Math.max(map.getZoom(), 8), {
                    duration: 0.6,
                });
                if (openPopup) {
                    t.marker.openPopup();
                }
            }
        });
    }

    // 요약 수치 업데이트
    function updateStatsUI() {
        statRailwaysEl.textContent = appData.stats.railway_count + "개";
        statTrainsEl.textContent = appData.stats.train_count + "대";
        statGridTotalEl.textContent = appData.stats.total_cells + "개";
        statGridOverlapEl.textContent = appData.stats.overlap_cells + "개";
        hudActiveTrainsEl.textContent = "운행 " + appData.stats.train_count + "대";
    }

    function formatClock(totalSeconds) {
        const sec = Math.floor(totalSeconds) % 60;
        const min = Math.floor(totalSeconds / 60) % 60;
        const hr = Math.floor(totalSeconds / 3600) % 24;
        return (
            String(hr).padStart(2, "0") +
            ":" +
            String(min).padStart(2, "0") +
            ":" +
            String(sec).padStart(2, "0")
        );
    }

    function updatePlayPauseUI() {
        const label = isRunning ? "일시정지" : "운행 재개";
        playPauseBtn.textContent = label;
        quickPlayPauseBtn.textContent = label;
        simStatusBadge.classList.toggle("paused", !isRunning);
        simStatusBadge.innerHTML =
            '<span class="pulse-dot"></span> ' + (isRunning ? "운행 중" : "일시정지");
    }

    // 60fps 연속 열차 애니메이션 루프
    let lastFrameTime = performance.now();
    function animate(now) {
        const dt = Math.min(0.1, (now - lastFrameTime) / 1000);
        lastFrameTime = now;

        const shouldSampleTrail = now - lastTrailSampleTime > 140;
        const shouldSyncUi = now - lastUiSyncTime > 220;

        if (isRunning) {
            simElapsedSec += dt * simSpeedFactor;

            simTrains.forEach(function (train) {
                train.distMeters +=
                    train.direction * train.baseSpeedMps * simSpeedFactor * dt;

                while (
                    train.distMeters > train.totalDistMeters ||
                    train.distMeters < 0
                ) {
                    if (train.distMeters > train.totalDistMeters) {
                        train.distMeters =
                            train.totalDistMeters -
                            (train.distMeters - train.totalDistMeters);
                        train.direction = -1;
                        train.trailPoints = [];
                    } else if (train.distMeters < 0) {
                        train.distMeters = -train.distMeters;
                        train.direction = 1;
                        train.trailPoints = [];
                    }
                }

                const [lat, lon] = interpolatePosition(train);
                train.lat = lat;
                train.lon = lon;
                train.marker.setLatLng([lat, lon]);

                if (shouldSampleTrail) {
                    train.trailPoints.push([lat, lon]);
                    if (train.trailPoints.length > 18) {
                        train.trailPoints.shift();
                    }
                    train.trailPolyline.setLatLngs(train.trailPoints);
                }

                if (followTrainId === train.id) {
                    map.panTo([lat, lon], { animate: false });
                }
            });

            if (shouldSampleTrail) {
                lastTrailSampleTime = now;
            }
        }

        if (shouldSyncUi) {
            lastUiSyncTime = now;
            hudClockEl.textContent = formatClock(simElapsedSec);

            simTrains.forEach(function (train) {
                if (train.marker.isPopupOpen()) {
                    train.marker.setPopupContent(formatPopupHtml(train));
                }
                const dom = trainCardDomMap.get(train.id);
                if (dom) {
                    const pct = Math.round(
                        (train.distMeters / train.totalDistMeters) * 100
                    );
                    dom.dirEl.textContent = train.direction === 1 ? "하행 →" : "← 상행";
                    dom.pctEl.textContent = pct + "%";
                    dom.fillEl.style.width = pct + "%";
                }
            });
        }

        requestAnimationFrame(animate);
    }

    // 반응형 사이드바 & 범례 제어
    function isMobileView() {
        return window.innerWidth <= 900;
    }

    function closeMobileSidebarIfNarrow() {
        if (isMobileView()) {
            appShell.classList.remove("mobile-sidebar-open");
            sidebarToggleBtn.setAttribute("aria-expanded", "false");
        }
    }

    sidebarToggleBtn.addEventListener("click", function () {
        if (isMobileView()) {
            const open = appShell.classList.toggle("mobile-sidebar-open");
            sidebarToggleBtn.setAttribute("aria-expanded", String(open));
        } else {
            const collapsed = appShell.classList.toggle("sidebar-collapsed");
            sidebarToggleBtn.setAttribute("aria-expanded", String(!collapsed));
            setTimeout(function () {
                map.invalidateSize();
            }, 260);
        }
    });

    sidebarBackdrop.addEventListener("click", closeMobileSidebarIfNarrow);

    legendToggleBtn.addEventListener("click", function () {
        const collapsed = mapLegend.classList.toggle("collapsed");
        legendToggleBtn.setAttribute("aria-expanded", String(!collapsed));
    });

    if (window.innerWidth <= 640) {
        mapLegend.classList.add("collapsed");
        legendToggleBtn.setAttribute("aria-expanded", "false");
    }

    window.addEventListener("resize", function () {
        if (!isMobileView()) {
            appShell.classList.remove("mobile-sidebar-open");
        }
        map.invalidateSize();
    });

    // 사용자 드래그 시 자동 추적 해제
    map.on("dragstart", function () {
        if (followTrainId) {
            setFollowTrain(null, false);
        }
    });

    // 버튼 이벤트 바인딩
    function togglePlayPause() {
        isRunning = !isRunning;
        updatePlayPauseUI();
    }

    playPauseBtn.addEventListener("click", togglePlayPause);
    quickPlayPauseBtn.addEventListener("click", togglePlayPause);

    resetSimBtn.addEventListener("click", function () {
        simElapsedSec = 0;
        simTrains.forEach(function (t) {
            t.distMeters = t.totalDistMeters * t.initialRatio;
            t.direction = t.initialDirection;
            const [lat, lon] = interpolatePosition(t);
            t.lat = lat;
            t.lon = lon;
            t.trailPoints = [[lat, lon]];
            t.marker.setLatLng([lat, lon]);
            t.trailPolyline.setLatLngs(t.trailPoints);
        });
        hudClockEl.textContent = "00:00:00";
    });

    fitBoundsBtn.addEventListener("click", function () {
        setFollowTrain(null, false);
        map.fitBounds(appData.bounds, { padding: [24, 24] });
        closeMobileSidebarIfNarrow();
    });

    speedButtons.forEach(function (btn) {
        btn.addEventListener("click", function () {
            speedButtons.forEach(function (b) {
                b.classList.remove("active");
            });
            btn.classList.add("active");
            simSpeedFactor = Number(btn.dataset.speed) || 60;
            const mult = (simSpeedFactor / 60).toFixed(simSpeedFactor === 30 ? 1 : 0);
            speedValueLabel.textContent =
                simSpeedFactor + "x (" + mult + "x 시뮬레이션)";
        });
    });

    densitySelect.addEventListener("change", async function () {
        const count = Number(densitySelect.value) || 2;
        densityLabel.textContent = count + "대/노선";
        exportFoliumLink.href = "/export-html?trains_per_line=" + count;

        try {
            const res = await fetch("/api/map-data?trains_per_line=" + count);
            if (!res.ok) throw new Error("API 요청 실패");
            appData = await res.json();
            setFollowTrain(null, false);
            initTrains(appData.trains);
            updateStatsUI();
        } catch (err) {
            console.error(err);
        }
    });

    layerBaseMapCheckbox.addEventListener("change", function () {
        if (layerBaseMapCheckbox.checked) {
            if (!map.hasLayer(baseTileLayer)) map.addLayer(baseTileLayer);
        } else if (map.hasLayer(baseTileLayer)) {
            map.removeLayer(baseTileLayer);
        }
    });

    layerRailwaysCheckbox.addEventListener("change", renderRailwayLayer);
    layerBufferCheckbox.addEventListener("change", renderBufferLayer);
    layerOverlapOnlyCheckbox.addEventListener("change", renderBufferLayer);
    layerTrainsCheckbox.addEventListener("change", applyRouteFilterToTrains);
    layerTrailsCheckbox.addEventListener("change", applyRouteFilterToTrains);
    clearRouteFilterBtn.addEventListener("click", function () {
        selectRoute(null);
    });

    // 초기 렌더링 및 시작
    renderBufferLayer();
    renderRailwayLayer();
    renderRouteList();
    initTrains(appData.trains);
    updateStatsUI();
    updatePlayPauseUI();
    map.fitBounds(appData.bounds, { padding: [24, 24] });

    requestAnimationFrame(animate);
})();
