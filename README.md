# CesiumEditTool

PHP + SQLite/SpatiaLite + CesiumJS 的 3D 地理情境編輯器。V1 聚焦淡江大橋植栽點位、CSV 匯入、區域散佈、資產引用、專案/版本/圖層管理。

## 快速啟動

```powershell
$php = 'C:\ms4w_MSSQL\Apache\php\php.exe'
& $php .\scripts\bootstrap_db.php
& $php .\scripts\smoke_test.php
& $php -S 127.0.0.1:8026 -t .
```

開啟：

```text
http://127.0.0.1:8026/
```

## 已完成能力

- 淡江大橋示範專案，預設中心 `121.4174, 25.1737`。
- SpatiaLite schema：project、version、layer、asset、tree、scatter、annotation 預留。
- CesiumJS Web 編輯器：選取、點樹、畫散佈區、放置場景元件、CSV 匯入、GeoJSON/CSV/Manifest 匯出。
- 樹點資料存 SQLite，geometry 使用 EPSG:4326 Point。
- 場景元件支援：
  - 建物量體：點位 + box 尺寸。
  - 水面：面狀或點狀水面範圍。
  - 道路/步道：線狀 corridor。
  - 地表貼皮：面狀 polygon。
  - 設施物件：點狀 symbol，後續可替換 glTF/ion asset。
- CSV 匯入支援：
  - `lon,lat`
  - `x,y,epsg`，目前保證 `4326`、`3826`
  - 選填 `name,asset_id,asset_name,height_m,scale,rotation_deg,trunk_diameter_m,crown_radius_m`
- 散佈區使用 polygon + density + seed，重跑可重現同一批點位。

## API

```text
api/health.php
api/projects.php
api/assets.php
api/trees.php
api/scene_items.php
api/import_csv.php
api/scatter.php
api/export.php
```

常用測試：

```powershell
& $php .\api\health.php
& $php .\api\projects.php
& $php .\api\trees.php action=list limit=10
& $php .\api\export.php format=geojson
```

## Cesium ion

未設定 token 時仍可用 Esri World Imagery 作底圖。若要接 ion / Google Photorealistic 3D Tiles：

```powershell
$env:CESIUM_ION_TOKEN = 'your-token'
& $php -S 127.0.0.1:8026 -t .
```

V1 不直接載入 Google Photorealistic 3D Tiles；第二階段再加入切除、補洞、水域 shader 與 ready gate。

## Git checkpoint

本專案採階段式 commit。每段完成後先跑 lint / smoke / UI 基本驗證，再 commit 並在 commit message 寫清楚完成能力。
