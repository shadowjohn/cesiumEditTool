<?php
declare(strict_types=1);

require __DIR__ . '/inc/include.php';

$config = app_config();
$boot = [
    'appName' => $config['app_name'],
    'cesiumVersion' => $config['cesium_version'],
    'cesiumIonToken' => $config['cesium_ion_token'],
    'hasIonToken' => $config['cesium_ion_token'] !== '',
    'apiBase' => 'api',
    'defaultProject' => $config['default_project'],
];
$cesiumVersion = htmlspecialchars((string)$config['cesium_version'], ENT_QUOTES, 'UTF-8');
?>
<!doctype html>
<html lang="zh-Hant">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>CesiumEditTool</title>
    <script>
        window.CESIUM_BASE_URL = "https://cdn.jsdelivr.net/npm/cesium@<?= $cesiumVersion ?>/Build/Cesium/";
        window.CesiumEditBoot = <?= json_encode($boot, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES) ?>;
    </script>
    <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css">
    <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/cesium@<?= $cesiumVersion ?>/Build/Cesium/Widgets/widgets.css">
    <link rel="stylesheet" href="public/css/app.css">
</head>
<body>
<main id="appShell">
    <div id="cesiumContainer" data-testid="cesium-viewer"></div>

    <nav id="toolRail" aria-label="編輯工具">
        <button class="tool-button active" type="button" data-mode="select" title="選取" data-testid="mode-select">
            <i data-lucide="mouse-pointer-2"></i>
        </button>
        <button class="tool-button" type="button" data-mode="add-tree" title="點樹" data-testid="mode-add-tree">
            <i data-lucide="tree-pine"></i>
        </button>
        <button class="tool-button" type="button" data-mode="draw-scatter" title="散佈區" data-testid="mode-draw-scatter">
            <i data-lucide="pentagon"></i>
        </button>
        <button class="tool-button" type="button" id="btnZoomHome" title="回專案範圍" data-testid="zoom-home">
            <i data-lucide="locate-fixed"></i>
        </button>
    </nav>

    <aside id="rightPanel" aria-label="屬性面板">
        <header class="panel-header">
            <div>
                <div class="app-title">CesiumEditTool</div>
                <div id="projectName" class="app-subtitle">Loading</div>
            </div>
            <span id="treeCountBadge" class="count-badge">0</span>
        </header>

        <section class="panel-section">
            <label class="form-label" for="versionSelect">版本</label>
            <select id="versionSelect" class="form-select form-select-sm"></select>
            <label class="form-label mt-2" for="layerSelect">圖層</label>
            <select id="layerSelect" class="form-select form-select-sm"></select>
            <label class="form-label mt-2" for="assetSelect">資產</label>
            <select id="assetSelect" class="form-select form-select-sm"></select>
        </section>

        <section class="panel-section">
            <div class="section-title">樹點</div>
            <input id="treeId" type="hidden">
            <label class="form-label" for="treeName">名稱</label>
            <input id="treeName" class="form-control form-control-sm" type="text" placeholder="樹點名稱">
            <div class="field-grid mt-2">
                <div>
                    <label class="form-label" for="treeLon">Lon</label>
                    <input id="treeLon" class="form-control form-control-sm" type="number" step="0.0000001">
                </div>
                <div>
                    <label class="form-label" for="treeLat">Lat</label>
                    <input id="treeLat" class="form-control form-control-sm" type="number" step="0.0000001">
                </div>
                <div>
                    <label class="form-label" for="treeHeight">高度</label>
                    <input id="treeHeight" class="form-control form-control-sm" type="number" step="0.1" value="0">
                </div>
                <div>
                    <label class="form-label" for="treeScale">比例</label>
                    <input id="treeScale" class="form-control form-control-sm" type="number" step="0.05" value="1">
                </div>
                <div>
                    <label class="form-label" for="treeRotation">旋轉</label>
                    <input id="treeRotation" class="form-control form-control-sm" type="number" step="1" value="0">
                </div>
                <div>
                    <label class="form-label" for="treeCrown">冠幅</label>
                    <input id="treeCrown" class="form-control form-control-sm" type="number" step="0.1" value="0">
                </div>
            </div>
            <div class="button-row mt-3">
                <button id="btnSaveTree" class="btn btn-sm btn-success" type="button">
                    <i data-lucide="save"></i><span>儲存</span>
                </button>
                <button id="btnDeleteTree" class="btn btn-sm btn-outline-danger" type="button">
                    <i data-lucide="trash-2"></i><span>刪除</span>
                </button>
            </div>
        </section>

        <section class="panel-section">
            <div class="section-title">散佈</div>
            <label class="form-label" for="scatterName">名稱</label>
            <input id="scatterName" class="form-control form-control-sm" type="text" value="淡江植栽散佈">
            <div class="field-grid mt-2">
                <div>
                    <label class="form-label" for="scatterDensity">株/ha</label>
                    <input id="scatterDensity" class="form-control form-control-sm" type="number" step="1" value="45">
                </div>
                <div>
                    <label class="form-label" for="scatterSeed">Seed</label>
                    <input id="scatterSeed" class="form-control form-control-sm" type="number" step="1" value="20260516">
                </div>
                <div>
                    <label class="form-label" for="scatterMinScale">最小比例</label>
                    <input id="scatterMinScale" class="form-control form-control-sm" type="number" step="0.05" value="0.85">
                </div>
                <div>
                    <label class="form-label" for="scatterMaxScale">最大比例</label>
                    <input id="scatterMaxScale" class="form-control form-control-sm" type="number" step="0.05" value="1.25">
                </div>
            </div>
            <div class="button-row mt-3">
                <button id="btnPreviewScatter" class="btn btn-sm btn-outline-info" type="button">
                    <i data-lucide="sparkles"></i><span>預覽</span>
                </button>
                <button id="btnCommitScatter" class="btn btn-sm btn-success" type="button">
                    <i data-lucide="check"></i><span>寫入</span>
                </button>
                <button id="btnClearScatter" class="btn btn-sm btn-outline-light" type="button">
                    <i data-lucide="eraser"></i>
                </button>
            </div>
            <div id="scatterMeta" class="mini-meta mt-2">0 點</div>
        </section>

        <section class="panel-section">
            <div class="section-title">CSV</div>
            <input id="csvFile" class="form-control form-control-sm" type="file" accept=".csv,text/csv">
            <button id="btnUploadCsv" class="btn btn-sm btn-outline-light w-100 mt-2" type="button">
                <i data-lucide="upload"></i><span>匯入</span>
            </button>
        </section>

        <section class="panel-section">
            <div class="section-title">輸出</div>
            <div class="export-grid">
                <a id="exportGeoJson" class="btn btn-sm btn-outline-light" href="#" target="_blank">GeoJSON</a>
                <a id="exportCsv" class="btn btn-sm btn-outline-light" href="#" target="_blank">CSV</a>
                <a id="exportManifest" class="btn btn-sm btn-outline-light" href="#" target="_blank">Manifest</a>
            </div>
        </section>
    </aside>

    <footer id="statusBar">
        <span id="modeLabel">選取</span>
        <span id="coordLabel">-</span>
        <span id="readyLabel">Cesium loading</span>
        <span id="saveLabel">Ready</span>
    </footer>
</main>

<div class="toast-container position-fixed top-0 end-0 p-3" id="toastHost"></div>

<script src="https://code.jquery.com/jquery-3.7.1.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/js/bootstrap.bundle.min.js"></script>
<script src="https://cdn.jsdelivr.net/npm/cesium@<?= $cesiumVersion ?>/Build/Cesium/Cesium.js"></script>
<script src="https://unpkg.com/lucide@0.468.0/dist/umd/lucide.js"></script>
<script src="public/js/app.js"></script>
</body>
</html>
