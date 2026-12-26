import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import env from '../config/env.js';
import ApiError from '../utils/apiError.js';
import { HOSTEL_UPLOAD_DIR } from '../middleware/upload.js';

const signCloudinaryParams = (params, apiSecret) => {
  const sorted = Object.keys(params)
    .filter((k) => params[k] !== undefined && params[k] !== '')
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join('&');
  return crypto.createHash('sha1').update(`${sorted}${apiSecret}`).digest('hex');
};

const extractCloudinaryPublicId = (url) => {
  try {
    const parsed = new URL(url);
    const marker = '/upload/';
    const idx = parsed.pathname.indexOf(marker);
    if (idx === -1) return null;
    let rest = parsed.pathname.slice(idx + marker.length);
    rest = rest.replace(/^v\d+\//, '');
    const dotIdx = rest.lastIndexOf('.');
    return dotIdx > 0 ? rest.slice(0, dotIdx) : rest;
  } catch {
    return null;
  }
};

export const storeHostelImages = async (files = []) => {
  if (!files || files.length === 0) {
    throw new ApiError(400, 'Please select at least one image to upload');
  }

  if (!env.cloudinary.enabled) {
    return files.map((file) => ({
      url: `/uploads/hostels/${file.filename}`,
      publicId: `local:${file.filename}`,
      provider: 'local',
    }));
  }

  const uploaded = [];
  for (const file of files) {
    try {
      const timestamp = Math.floor(Date.now() / 1000);
      const folder = env.cloudinary.folder;
      const signature = signCloudinaryParams({ folder, timestamp }, env.cloudinary.apiSecret);

      const fileBuffer = await fs.promises.readFile(file.path);
      const blob = new Blob([fileBuffer], { type: file.mimetype });
      const formData = new FormData();
      formData.append('file', blob, file.filename);
      formData.append('api_key', env.cloudinary.apiKey);
      formData.append('timestamp', String(timestamp));
      formData.append('folder', folder);
      formData.append('signature', signature);

      const response = await fetch(
        `https://api.cloudinary.com/v1_1/${encodeURIComponent(env.cloudinary.cloudName)}/image/upload`,
        { method: 'POST', body: formData }
      );
      const result = await response.json();
      if (!response.ok || !result.secure_url) {
        throw new ApiError(502, result?.error?.message || 'Cloudinary image upload failed');
      }

      uploaded.push({
        url: result.secure_url,
        publicId: result.public_id,
        provider: 'cloudinary',
      });
    } finally {
      if (file.path && fs.existsSync(file.path)) {
        await fs.promises.unlink(file.path).catch(() => {});
      }
    }
  }

  return uploaded;
};

export const deleteStoredImage = async ({ url }) => {
  if (!url) return false;

  if (String(url).startsWith('/uploads/hostels/')) {
    const filename = path.basename(url);
    const resolved = path.resolve(HOSTEL_UPLOAD_DIR, filename);
    const safeRoot = path.resolve(HOSTEL_UPLOAD_DIR);
    if (!resolved.startsWith(safeRoot + path.sep)) {
      throw new ApiError(400, 'Invalid image path');
    }
    if (fs.existsSync(resolved)) {
      await fs.promises.unlink(resolved);
      return true;
    }
    return false;
  }

  if (env.cloudinary.enabled && String(url).includes('cloudinary.com')) {
    const publicId = extractCloudinaryPublicId(url);
    if (!publicId) return false;
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = signCloudinaryParams({ public_id: publicId, timestamp }, env.cloudinary.apiSecret);
    const formData = new FormData();
    formData.append('public_id', publicId);
    formData.append('api_key', env.cloudinary.apiKey);
    formData.append('timestamp', String(timestamp));
    formData.append('signature', signature);

    const response = await fetch(
      `https://api.cloudinary.com/v1_1/${encodeURIComponent(env.cloudinary.cloudName)}/image/destroy`,
      { method: 'POST', body: formData }
    );
    return response.ok;
  }

  return false;
};

