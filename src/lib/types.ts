export type ContentBlock = {
  id: string;
  page: string;
  section: string;
  title: string;
  body: string;
  icon: string;
  sort_order: number;
  updated_at?: string;
};

export type Release = {
  id: string;
  version: string;
  notes: string;
  released_at: string;
  iso_url: string | null;
  iso_sha256: string | null;
  iso_size_bytes: number | null;
  iso_storage_path?: string | null;
  usb_url: string | null;
  is_published?: boolean;
};

export type Profile = {
  id: string;
  email: string;
  display_name: string;
  avatar_path: string | null;
  plan: string;
  storage_quota_bytes: number;
  disabled_at: string | null;
  created_at?: string;
};

export type Device = {
  id: string;
  user_id?: string;
  device_name: string;
  model: string;
  mcos_version: string;
  fingerprint?: string;
  last_seen_at: string;
  removed_at: string | null;
};

export type CloudFile = {
  id: string;
  path: string;
  name: string;
  folder_path: string;
  storage_path: string;
  size_bytes: number;
  mime_type: string;
  updated_at: string;
};

export type CloudFolder = {
  id: string;
  path: string;
  name: string;
  parent_path: string;
};

export type KeySummary = {
  id: string;
  user_id?: string;
  release_id: string | null;
  last_group: string;
  status: "active" | "revoked";
  device_limit: number;
  created_at: string;
  revoked_at: string | null;
  version?: string | null;
  email?: string;
};

export type Activation = {
  id: string;
  key_id: string;
  device_id: string;
  created_at: string;
  revoked_at: string | null;
  device_name?: string;
  model?: string;
};
