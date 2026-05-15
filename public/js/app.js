/* global Cesium, bootstrap, lucide */
(function () {
    'use strict';

    const boot = window.CesiumEditBoot || {};
    const apiBase = boot.apiBase || 'api';
    const state = {
        viewer: null,
        mode: 'select',
        project: null,
        version: null,
        layers: [],
        assets: [],
        trees: [],
        treeEntities: new Map(),
        previewEntities: [],
        drawingPoints: [],
        drawingEntity: null,
        selectedTreeId: null,
        tileReady: false
    };

    window.dialogMyBoxOn = function (message, title, type) {
        const toastId = 'toast-' + Date.now();
        const tone = type === 'error' ? 'text-danger' : (type === 'success' ? 'text-success' : 'text-info');
        const html = `
            <div id="${toastId}" class="toast" role="status" aria-live="polite" aria-atomic="true">
                <div class="toast-header">
                    <strong class="me-auto ${tone}">${escapeHtml(title || '訊息')}</strong>
                    <button type="button" class="btn-close" data-bs-dismiss="toast" aria-label="Close"></button>
                </div>
                <div class="toast-body">${escapeHtml(message)}</div>
            </div>`;
        $('#toastHost').append(html);
        const el = document.getElementById(toastId);
        const toast = new bootstrap.Toast(el, { delay: 4200 });
        el.addEventListener('hidden.bs.toast', () => el.remove());
        toast.show();
    };

    window.myAjax_async_json = function (url, data, options) {
        const opt = options || {};
        const isFormData = data instanceof FormData;
        setSaving('Working');
        return $.ajax({
            url: url,
            method: opt.method || 'POST',
            data: data || {},
            dataType: 'json',
            processData: !isFormData,
            contentType: isFormData ? false : 'application/x-www-form-urlencoded; charset=UTF-8',
            timeout: opt.timeout || 45000
        }).then(function (resp) {
            setSaving('Ready');
            if (!resp || resp.ok === false) {
                const message = resp && resp.error ? resp.error : 'API 回應不合法';
                window.dialogMyBoxOn(message, '失敗', 'error');
                throw new Error(message);
            }
            return resp;
        }).catch(function (xhr) {
            setSaving('Error');
            const message = xhr && xhr.responseJSON && xhr.responseJSON.error ? xhr.responseJSON.error : (xhr.message || '連線失敗');
            window.dialogMyBoxOn(message, '失敗', 'error');
            throw xhr;
        });
    };

    $(init);

    function init() {
        if (window.lucide) {
            lucide.createIcons();
        }
        bindUi();
        initViewer();
        loadAll();
    }

    function initViewer() {
        if (boot.cesiumIonToken) {
            Cesium.Ion.defaultAccessToken = boot.cesiumIonToken;
        }

        const baseLayer = Cesium.ImageryLayer.fromProviderAsync(
            Cesium.ArcGisMapServerImageryProvider.fromUrl(
                'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer'
            )
        );

        state.viewer = new Cesium.Viewer('cesiumContainer', {
            baseLayer: baseLayer,
            terrainProvider: new Cesium.EllipsoidTerrainProvider(),
            baseLayerPicker: false,
            animation: false,
            timeline: false,
            geocoder: false,
            homeButton: false,
            sceneModePicker: false,
            navigationHelpButton: false,
            fullscreenButton: false,
            selectionIndicator: false,
            infoBox: false,
            shouldAnimate: true
        });
        state.viewer.scene.globe.depthTestAgainstTerrain = false;
        state.viewer.scene.globe.enableLighting = false;

        state.viewer.scene.globe.tileLoadProgressEvent.addEventListener(function (count) {
            state.tileReady = count === 0;
            $('#readyLabel').text(state.tileReady ? 'Cesium ready' : 'Tiles ' + count);
        });

        const handler = new Cesium.ScreenSpaceEventHandler(state.viewer.scene.canvas);
        handler.setInputAction(onMapClick, Cesium.ScreenSpaceEventType.LEFT_CLICK);
        handler.setInputAction(onMouseMove, Cesium.ScreenSpaceEventType.MOUSE_MOVE);
    }

    function bindUi() {
        $('.tool-button[data-mode]').on('click', function () {
            setMode($(this).data('mode'));
        });
        $('#btnZoomHome').on('click', zoomHome);
        $('#versionSelect').on('change', function () {
            const versionId = Number($(this).val());
            state.version = findById(state.versions, 'version_id', versionId);
            updateExportLinks();
            loadTrees();
        });
        $('#layerSelect').on('change', syncSelectedTreeDefaults);
        $('#assetSelect').on('change', syncSelectedTreeDefaults);
        $('#btnSaveTree').on('click', saveSelectedTree);
        $('#btnDeleteTree').on('click', deleteSelectedTree);
        $('#btnPreviewScatter').on('click', previewScatter);
        $('#btnCommitScatter').on('click', commitScatter);
        $('#btnClearScatter').on('click', clearScatterDraft);
        $('#btnUploadCsv').on('click', uploadCsv);
    }

    function loadAll() {
        window.myAjax_async_json(apiBase + '/projects.php', { action: 'list' }, { method: 'GET' })
            .then(function (resp) {
                state.projects = resp.projects || [];
                state.versions = resp.versions || [];
                state.layers = resp.layers || [];
                state.project = resp.context.project;
                state.version = resp.context.version;
                $('#projectName').text(state.project.name);
                fillVersionSelect();
                fillLayerSelect();
                zoomHome();
                return window.myAjax_async_json(apiBase + '/assets.php', { action: 'list', project_id: state.project.project_id }, { method: 'GET' });
            })
            .then(function (resp) {
                state.assets = resp.items || [];
                fillAssetSelect();
                updateExportLinks();
                return loadTrees();
            })
            .catch(function () {
                $('#projectName').text('尚未初始化');
            });
    }

    function loadTrees() {
        if (!state.project || !state.version) {
            return $.Deferred().resolve().promise();
        }
        return window.myAjax_async_json(apiBase + '/trees.php', {
            action: 'list',
            project_id: state.project.project_id,
            version_id: state.version.version_id,
            limit: 50000
        }, { method: 'GET' }).then(function (resp) {
            state.trees = resp.items || [];
            renderTrees();
            $('#treeCountBadge').text(state.trees.length);
            return resp;
        });
    }

    function fillVersionSelect() {
        const $select = $('#versionSelect').empty();
        state.versions
            .filter(v => Number(v.project_id) === Number(state.project.project_id))
            .forEach(function (version) {
                $('<option>')
                    .val(version.version_id)
                    .text(version.name)
                    .prop('selected', Number(version.version_id) === Number(state.version.version_id))
                    .appendTo($select);
            });
    }

    function fillLayerSelect() {
        const $select = $('#layerSelect').empty();
        state.layers
            .filter(l => Number(l.project_id) === Number(state.project.project_id) && l.layer_type !== 'annotations')
            .forEach(function (layer) {
                $('<option>')
                    .val(layer.layer_id)
                    .text(layer.name)
                    .appendTo($select);
            });
    }

    function fillAssetSelect() {
        const $select = $('#assetSelect').empty();
        state.assets
            .filter(a => a.kind === 'tree' && Number(a.is_active) === 1)
            .forEach(function (asset) {
                $('<option>')
                    .val(asset.asset_id)
                    .text(asset.name)
                    .appendTo($select);
            });
    }

    function renderTrees() {
        state.treeEntities.forEach(entity => state.viewer.entities.remove(entity));
        state.treeEntities.clear();
        state.trees.forEach(renderTree);
    }

    function renderTree(tree) {
        const asset = findById(state.assets, 'asset_id', Number(tree.asset_id)) || {};
        const metadata = parseJson(tree.asset_metadata_json || asset.metadata_json, {});
        const color = Cesium.Color.fromCssColorString(metadata.color || '#2fbf71');
        const height = Number(tree.height_m || 0);
        const position = Cesium.Cartesian3.fromDegrees(Number(tree.lon), Number(tree.lat), height);
        const entityOptions = {
            id: 'tree-' + tree.tree_id,
            position: position,
            properties: {
                treeId: Number(tree.tree_id)
            }
        };

        if (asset.source_ref && asset.source_type !== 'none') {
            entityOptions.model = {
                uri: modelUri(asset),
                scale: Number(tree.scale || asset.default_scale || 1),
                minimumPixelSize: 32,
                maximumScale: 80
            };
            entityOptions.orientation = Cesium.Transforms.headingPitchRollQuaternion(
                position,
                new Cesium.HeadingPitchRoll(Cesium.Math.toRadians(Number(tree.rotation_deg || 0)), 0, 0)
            );
        } else {
            entityOptions.point = {
                pixelSize: clamp(10 * Number(tree.scale || 1), 7, 20),
                color: color.withAlpha(0.95),
                outlineColor: Cesium.Color.WHITE.withAlpha(0.75),
                outlineWidth: 1,
                heightReference: Cesium.HeightReference.NONE,
                disableDepthTestDistance: Number.POSITIVE_INFINITY
            };
            entityOptions.label = {
                text: tree.name || '',
                font: '12px "Microsoft JhengHei", sans-serif',
                fillColor: Cesium.Color.WHITE,
                outlineColor: Cesium.Color.BLACK.withAlpha(0.7),
                outlineWidth: 2,
                pixelOffset: new Cesium.Cartesian2(0, -18),
                style: Cesium.LabelStyle.FILL_AND_OUTLINE,
                distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 900)
            };
        }

        const entity = state.viewer.entities.add(entityOptions);
        state.treeEntities.set(Number(tree.tree_id), entity);
    }

    function modelUri(asset) {
        if (asset.source_type === 'ion') {
            return Cesium.IonResource.fromAssetId(Number(asset.source_ref));
        }
        return asset.source_ref;
    }

    function onMapClick(movement) {
        const cartographic = windowPositionToCartographic(movement.position);
        if (!cartographic) {
            return;
        }
        const lon = Cesium.Math.toDegrees(cartographic.longitude);
        const lat = Cesium.Math.toDegrees(cartographic.latitude);
        const height = Math.max(0, cartographic.height || 0);

        if (state.mode === 'add-tree') {
            createTreeAt(lon, lat, height);
            return;
        }

        if (state.mode === 'draw-scatter') {
            state.drawingPoints.push([round(lon, 7), round(lat, 7)]);
            updateDrawingEntity();
            $('#scatterMeta').text(state.drawingPoints.length + ' 點');
            return;
        }

        const picked = state.viewer.scene.pick(movement.position);
        const treeId = picked && picked.id && picked.id.properties ? picked.id.properties.treeId.getValue() : null;
        if (treeId) {
            selectTree(Number(treeId));
        }
    }

    function onMouseMove(movement) {
        const cartographic = windowPositionToCartographic(movement.endPosition);
        if (!cartographic) {
            $('#coordLabel').text('-');
            return;
        }
        $('#coordLabel').text(
            round(Cesium.Math.toDegrees(cartographic.longitude), 6) + ', ' +
            round(Cesium.Math.toDegrees(cartographic.latitude), 6)
        );
    }

    function createTreeAt(lon, lat, height) {
        const asset = findById(state.assets, 'asset_id', Number($('#assetSelect').val())) || {};
        window.myAjax_async_json(apiBase + '/trees.php', {
            action: 'create',
            project_id: state.project.project_id,
            version_id: state.version.version_id,
            layer_id: Number($('#layerSelect').val()),
            asset_id: Number($('#assetSelect').val()),
            name: '點樹 ' + new Date().toLocaleTimeString('zh-TW', { hour12: false }),
            lon: round(lon, 7),
            lat: round(lat, 7),
            height_m: round(height, 2),
            scale: Number(asset.default_scale || 1),
            rotation_deg: Math.floor(Math.random() * 360)
        }).then(function (resp) {
            state.trees.push(resp.item);
            renderTree(resp.item);
            selectTree(Number(resp.tree_id));
            $('#treeCountBadge').text(state.trees.length);
            window.dialogMyBoxOn('樹點已建立', '完成', 'success');
        });
    }

    function selectTree(treeId) {
        state.selectedTreeId = treeId;
        const tree = state.trees.find(item => Number(item.tree_id) === treeId);
        if (!tree) {
            return;
        }
        $('#treeId').val(tree.tree_id);
        $('#treeName').val(tree.name);
        $('#treeLon').val(tree.lon);
        $('#treeLat').val(tree.lat);
        $('#treeHeight').val(tree.height_m);
        $('#treeScale').val(tree.scale);
        $('#treeRotation').val(tree.rotation_deg);
        $('#treeCrown').val(tree.crown_radius_m);
        $('#layerSelect').val(tree.layer_id);
        $('#assetSelect').val(tree.asset_id);
        const entity = state.treeEntities.get(treeId);
        if (entity) {
            state.viewer.selectedEntity = entity;
        }
    }

    function saveSelectedTree() {
        const treeId = Number($('#treeId').val());
        if (!treeId) {
            window.dialogMyBoxOn('尚未選取樹點', '提醒', 'error');
            return;
        }
        window.myAjax_async_json(apiBase + '/trees.php', {
            action: 'update',
            tree_id: treeId,
            layer_id: Number($('#layerSelect').val()),
            asset_id: Number($('#assetSelect').val()),
            name: $('#treeName').val(),
            lon: Number($('#treeLon').val()),
            lat: Number($('#treeLat').val()),
            height_m: Number($('#treeHeight').val()),
            scale: Number($('#treeScale').val()),
            rotation_deg: Number($('#treeRotation').val()),
            crown_radius_m: Number($('#treeCrown').val())
        }).then(function (resp) {
            const idx = state.trees.findIndex(item => Number(item.tree_id) === treeId);
            if (idx >= 0) {
                state.trees[idx] = resp.item;
            }
            renderTrees();
            selectTree(treeId);
            window.dialogMyBoxOn('樹點已更新', '完成', 'success');
        });
    }

    function deleteSelectedTree() {
        const treeId = Number($('#treeId').val());
        if (!treeId) {
            window.dialogMyBoxOn('尚未選取樹點', '提醒', 'error');
            return;
        }
        window.myAjax_async_json(apiBase + '/trees.php', {
            action: 'delete',
            tree_id: treeId
        }).then(function () {
            state.trees = state.trees.filter(item => Number(item.tree_id) !== treeId);
            $('#treeId').val('');
            $('#treeName').val('');
            state.selectedTreeId = null;
            renderTrees();
            $('#treeCountBadge').text(state.trees.length);
            window.dialogMyBoxOn('樹點已刪除', '完成', 'success');
        });
    }

    function previewScatter() {
        if (state.drawingPoints.length < 3) {
            window.dialogMyBoxOn('散佈區至少需要 3 點', '提醒', 'error');
            return;
        }
        window.myAjax_async_json(apiBase + '/scatter.php', scatterPayload('preview')).then(function (resp) {
            clearPreviewEntities();
            resp.points.forEach(function (point) {
                const entity = state.viewer.entities.add({
                    position: Cesium.Cartesian3.fromDegrees(point.lon, point.lat, point.height_m || 0),
                    point: {
                        pixelSize: 6,
                        color: Cesium.Color.CYAN.withAlpha(0.75),
                        outlineColor: Cesium.Color.WHITE.withAlpha(0.6),
                        outlineWidth: 1,
                        disableDepthTestDistance: Number.POSITIVE_INFINITY
                    }
                });
                state.previewEntities.push(entity);
            });
            $('#scatterMeta').text(resp.generated_count + ' 株 / ' + Math.round(resp.area_m2) + ' m2');
        });
    }

    function commitScatter() {
        if (state.drawingPoints.length < 3) {
            window.dialogMyBoxOn('散佈區至少需要 3 點', '提醒', 'error');
            return;
        }
        window.myAjax_async_json(apiBase + '/scatter.php', scatterPayload('commit')).then(function (resp) {
            window.dialogMyBoxOn('散佈寫入 ' + resp.generated_count + ' 株', '完成', 'success');
            clearScatterDraft();
            loadTrees();
        });
    }

    function scatterPayload(action) {
        return {
            action: action,
            project_id: state.project.project_id,
            version_id: state.version.version_id,
            layer_id: Number($('#layerSelect').val()),
            asset_id: Number($('#assetSelect').val()),
            name: $('#scatterName').val(),
            polygon: JSON.stringify(state.drawingPoints),
            density_per_ha: Number($('#scatterDensity').val()),
            seed: Number($('#scatterSeed').val()),
            min_scale: Number($('#scatterMinScale').val()),
            max_scale: Number($('#scatterMaxScale').val())
        };
    }

    function uploadCsv() {
        const file = document.getElementById('csvFile').files[0];
        if (!file) {
            window.dialogMyBoxOn('尚未選取 CSV', '提醒', 'error');
            return;
        }
        const form = new FormData();
        form.append('file', file);
        form.append('project_id', state.project.project_id);
        form.append('version_id', state.version.version_id);
        form.append('layer_id', Number($('#layerSelect').val()));
        form.append('asset_id', Number($('#assetSelect').val()));
        window.myAjax_async_json(apiBase + '/import_csv.php', form, { method: 'POST', timeout: 120000 }).then(function (resp) {
            window.dialogMyBoxOn('匯入 ' + resp.imported + ' 筆，錯誤 ' + resp.error_count + ' 筆', 'CSV', 'success');
            loadTrees();
        });
    }

    function setMode(mode) {
        state.mode = mode;
        $('.tool-button[data-mode]').removeClass('active');
        $('.tool-button[data-mode="' + mode + '"]').addClass('active');
        const label = mode === 'add-tree' ? '點樹' : (mode === 'draw-scatter' ? '散佈區' : '選取');
        $('#modeLabel').text(label);
    }

    function updateDrawingEntity() {
        if (state.drawingEntity) {
            state.viewer.entities.remove(state.drawingEntity);
            state.drawingEntity = null;
        }
        const positions = state.drawingPoints.map(p => Cesium.Cartesian3.fromDegrees(p[0], p[1], 0));
        if (positions.length === 0) {
            return;
        }
        if (positions.length >= 3) {
            state.drawingEntity = state.viewer.entities.add({
                polygon: {
                    hierarchy: positions,
                    material: Cesium.Color.fromCssColorString('#26b8c7').withAlpha(0.24),
                    outline: true,
                    outlineColor: Cesium.Color.CYAN
                },
                polyline: {
                    positions: positions.concat([positions[0]]),
                    width: 2,
                    material: Cesium.Color.CYAN
                }
            });
        } else {
            state.drawingEntity = state.viewer.entities.add({
                polyline: {
                    positions: positions,
                    width: 2,
                    material: Cesium.Color.CYAN
                }
            });
        }
    }

    function clearScatterDraft() {
        state.drawingPoints = [];
        if (state.drawingEntity) {
            state.viewer.entities.remove(state.drawingEntity);
            state.drawingEntity = null;
        }
        clearPreviewEntities();
        $('#scatterMeta').text('0 點');
    }

    function clearPreviewEntities() {
        state.previewEntities.forEach(entity => state.viewer.entities.remove(entity));
        state.previewEntities = [];
    }

    function syncSelectedTreeDefaults() {
        if (!$('#treeId').val()) {
            const asset = findById(state.assets, 'asset_id', Number($('#assetSelect').val()));
            if (asset) {
                $('#treeScale').val(asset.default_scale || 1);
            }
        }
    }

    function zoomHome() {
        const project = state.project || boot.defaultProject;
        const lon = Number(project.center_lon || project.centerLon || boot.defaultProject.center_lon);
        const lat = Number(project.center_lat || project.centerLat || boot.defaultProject.center_lat);
        const center = Cesium.Cartesian3.fromDegrees(lon, lat, Number(project.center_height || 0));
        const camera = parseJson(project.camera_json, boot.defaultProject.camera || {});
        state.viewer.camera.flyToBoundingSphere(new Cesium.BoundingSphere(center, Number(camera.range || 1800)), {
            duration: 0.8,
            offset: new Cesium.HeadingPitchRange(
                Cesium.Math.toRadians(Number(camera.heading || 0)),
                Cesium.Math.toRadians(Number(camera.pitch || -45)),
                Number(camera.range || 1800)
            )
        });
    }

    function updateExportLinks() {
        if (!state.project || !state.version) {
            return;
        }
        const base = apiBase + '/export.php?project_id=' + encodeURIComponent(state.project.project_id)
            + '&version_id=' + encodeURIComponent(state.version.version_id);
        $('#exportGeoJson').attr('href', base + '&format=geojson');
        $('#exportCsv').attr('href', base + '&format=csv');
        $('#exportManifest').attr('href', base + '&format=manifest');
    }

    function windowPositionToCartographic(position) {
        if (!position || !state.viewer) {
            return null;
        }
        let cartesian = null;
        if (state.viewer.scene.pickPositionSupported) {
            cartesian = state.viewer.scene.pickPosition(position);
        }
        if (!Cesium.defined(cartesian)) {
            cartesian = state.viewer.camera.pickEllipsoid(position, state.viewer.scene.globe.ellipsoid);
        }
        if (!Cesium.defined(cartesian)) {
            return null;
        }
        return Cesium.Cartographic.fromCartesian(cartesian);
    }

    function findById(items, key, id) {
        return (items || []).find(item => Number(item[key]) === Number(id));
    }

    function parseJson(value, fallback) {
        if (!value) {
            return fallback;
        }
        if (typeof value === 'object') {
            return value;
        }
        try {
            return JSON.parse(value);
        } catch (e) {
            return fallback;
        }
    }

    function clamp(value, min, max) {
        return Math.max(min, Math.min(max, value));
    }

    function round(value, digits) {
        const scale = Math.pow(10, digits);
        return Math.round(Number(value) * scale) / scale;
    }

    function escapeHtml(value) {
        return String(value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }

    function setSaving(text) {
        $('#saveLabel').text(text);
    }
})();
