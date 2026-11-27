# 대한민국 철도 실시간 시각화 & 연속 열차 시뮬레이션 (Flask WebApp)

기초 Folium 스크립트의 철도 노선, 5km 영향권 격자 분석, 열차 시각화 기능을 Python Flask 기반의 **반응형 웹 애플리케이션**과 **60fps 연속 열차 시뮬레이션**으로 업그레이드한 프로젝트입니다.

## 주요 업그레이드 사항

1. **반응형 웹 UI (`templates/index.html`, `static/css/style.css`)**
   - 데스크톱: 상단 헤더 + 접이식 사이드바 + 전체 화면(`100dvh`) 지도 레이아웃
   - 태블릿/모바일: 슬라이드 인 드로어 사이드바 및 접이식 한글 범례 지원
2. **연속 열차 이동 시뮬레이션 (`static/js/simulation.js`, `railway_service.py`)**
   - `requestAnimationFrame` 기반 60fps 연속 보간 이동
   - 노선별 실제 거리(m) 비례 등속 운행 및 양방향(상행/하행) 부드러운 왕복 교행
   - 노선당 투입 열차 수(1~4대/노선), 배속(0.5x~8x), 일시정지/재개, 열차 위치 추적, 이동 궤적 표시 지원
3. **5km 영향권 격자 분석 & Folium HTML 내보내기**
   - `distance_to_segment`, `railway_distance` 기반 중첩/비중첩 5km 격자 분석
   - `/export-html` 경로를 통해 기존 Folium 단일 HTML 파일로도 다운로드 가능

## 실행 방법

```bash
cd webapp
python app.py
```

브라우저에서 `http://localhost:5000` 으로 접속하세요.
