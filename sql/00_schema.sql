PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS projects (
    project_id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    center_lon REAL NOT NULL,
    center_lat REAL NOT NULL,
    center_height REAL NOT NULL DEFAULT 0,
    camera_json TEXT NOT NULL DEFAULT '{}',
    cesium_ion_token_key TEXT NOT NULL DEFAULT '',
    is_default INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS project_versions (
    version_id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    code TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft',
    is_active INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(project_id) ON DELETE CASCADE,
    UNIQUE(project_id, code)
);

CREATE TABLE IF NOT EXISTS layers (
    layer_id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    layer_type TEXT NOT NULL DEFAULT 'trees',
    sort_order INTEGER NOT NULL DEFAULT 100,
    is_visible INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(project_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_layers_project ON layers(project_id, sort_order);

CREATE TABLE IF NOT EXISTS assets (
    asset_id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NULL,
    kind TEXT NOT NULL DEFAULT 'tree',
    name TEXT NOT NULL,
    source_type TEXT NOT NULL DEFAULT 'none',
    source_ref TEXT NOT NULL DEFAULT '',
    preview_url TEXT NOT NULL DEFAULT '',
    default_height REAL NOT NULL DEFAULT 0,
    default_scale REAL NOT NULL DEFAULT 1,
    metadata_json TEXT NOT NULL DEFAULT '{}',
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(project_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_assets_project_kind ON assets(project_id, kind, is_active);

CREATE TABLE IF NOT EXISTS scatter_areas (
    scatter_area_id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL,
    version_id INTEGER NOT NULL,
    layer_id INTEGER NOT NULL,
    asset_id INTEGER NOT NULL,
    name TEXT NOT NULL,
    density_per_ha REAL NOT NULL DEFAULT 30,
    seed INTEGER NOT NULL DEFAULT 1,
    min_scale REAL NOT NULL DEFAULT 0.85,
    max_scale REAL NOT NULL DEFAULT 1.25,
    min_height_m REAL NOT NULL DEFAULT 0,
    max_height_m REAL NOT NULL DEFAULT 0,
    area_m2 REAL NOT NULL DEFAULT 0,
    generated_count INTEGER NOT NULL DEFAULT 0,
    rules_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(project_id) ON DELETE CASCADE,
    FOREIGN KEY (version_id) REFERENCES project_versions(version_id) ON DELETE CASCADE,
    FOREIGN KEY (layer_id) REFERENCES layers(layer_id) ON DELETE RESTRICT,
    FOREIGN KEY (asset_id) REFERENCES assets(asset_id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_scatter_project_version ON scatter_areas(project_id, version_id);

CREATE TABLE IF NOT EXISTS tree_instances (
    tree_id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL,
    version_id INTEGER NOT NULL,
    layer_id INTEGER NOT NULL,
    asset_id INTEGER NOT NULL,
    scatter_area_id INTEGER NULL,
    name TEXT NOT NULL DEFAULT '',
    lon REAL NOT NULL,
    lat REAL NOT NULL,
    height_m REAL NOT NULL DEFAULT 0,
    scale REAL NOT NULL DEFAULT 1,
    rotation_deg REAL NOT NULL DEFAULT 0,
    trunk_diameter_m REAL NOT NULL DEFAULT 0,
    crown_radius_m REAL NOT NULL DEFAULT 0,
    source TEXT NOT NULL DEFAULT 'manual',
    properties_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(project_id) ON DELETE CASCADE,
    FOREIGN KEY (version_id) REFERENCES project_versions(version_id) ON DELETE CASCADE,
    FOREIGN KEY (layer_id) REFERENCES layers(layer_id) ON DELETE RESTRICT,
    FOREIGN KEY (asset_id) REFERENCES assets(asset_id) ON DELETE RESTRICT,
    FOREIGN KEY (scatter_area_id) REFERENCES scatter_areas(scatter_area_id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_tree_project_version_xy ON tree_instances(project_id, version_id, lon, lat);
CREATE INDEX IF NOT EXISTS idx_tree_layer ON tree_instances(layer_id);
CREATE INDEX IF NOT EXISTS idx_tree_asset ON tree_instances(asset_id);

CREATE TABLE IF NOT EXISTS scene_items (
    item_id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL,
    version_id INTEGER NOT NULL,
    layer_id INTEGER NOT NULL,
    asset_id INTEGER NOT NULL,
    item_type TEXT NOT NULL DEFAULT 'object',
    geometry_type TEXT NOT NULL DEFAULT 'POINT',
    name TEXT NOT NULL DEFAULT '',
    lon REAL NOT NULL DEFAULT 0,
    lat REAL NOT NULL DEFAULT 0,
    height_m REAL NOT NULL DEFAULT 0,
    width_m REAL NOT NULL DEFAULT 10,
    length_m REAL NOT NULL DEFAULT 10,
    depth_m REAL NOT NULL DEFAULT 0,
    scale REAL NOT NULL DEFAULT 1,
    rotation_deg REAL NOT NULL DEFAULT 0,
    color TEXT NOT NULL DEFAULT '#e3b44b',
    opacity REAL NOT NULL DEFAULT 0.75,
    source TEXT NOT NULL DEFAULT 'manual',
    properties_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(project_id) ON DELETE CASCADE,
    FOREIGN KEY (version_id) REFERENCES project_versions(version_id) ON DELETE CASCADE,
    FOREIGN KEY (layer_id) REFERENCES layers(layer_id) ON DELETE RESTRICT,
    FOREIGN KEY (asset_id) REFERENCES assets(asset_id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_scene_items_project_version ON scene_items(project_id, version_id, item_type);
CREATE INDEX IF NOT EXISTS idx_scene_items_layer ON scene_items(layer_id);
CREATE INDEX IF NOT EXISTS idx_scene_items_asset ON scene_items(asset_id);

CREATE TABLE IF NOT EXISTS annotations (
    annotation_id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL,
    version_id INTEGER NOT NULL,
    layer_id INTEGER NULL,
    title TEXT NOT NULL DEFAULT '',
    body TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'open',
    lon REAL NOT NULL,
    lat REAL NOT NULL,
    height_m REAL NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (project_id) REFERENCES projects(project_id) ON DELETE CASCADE,
    FOREIGN KEY (version_id) REFERENCES project_versions(version_id) ON DELETE CASCADE,
    FOREIGN KEY (layer_id) REFERENCES layers(layer_id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_annotations_project_version ON annotations(project_id, version_id, status);
