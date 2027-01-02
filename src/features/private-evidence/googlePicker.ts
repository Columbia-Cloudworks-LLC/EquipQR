/// <reference types="google.picker" />
/// <reference types="google.accounts" />
import type { Selection } from './intake';
import { fileTypes } from './api';
import { validateFile } from './sources';

declare const gapi: { load: (feature: string, options: { callback: () => void; onerror: () => void; timeout: number; ontimeout: () => void }) => void };
const client = import.meta.env.VITE_GOOGLE_WORKSPACE_CLIENT_ID;
const key = import.meta.env.VITE_GOOGLE_PICKER_API_KEY;
export const pickerConfigured = !!(client && key);
let loading: Promise<void> | undefined;
function script(url: string) {
  return new Promise<void>((resolve,reject) => {
    const element = document.createElement('script');
    element.src = url;
    element.onload = () => resolve();
    element.onerror = () => reject(new Error('Unable to load Google Picker.'));
    document.head.appendChild(element);
  });
}
export function loadPicker() {
  loading ??= Promise.all([
    script('https://accounts.google.com/gsi/client'),
    script('https://apis.google.com/js/api.js').then(() => new Promise<void>((resolve,reject) => {
      gapi.load('picker', { callback: resolve, onerror: reject, timeout: 15000, ontimeout: reject });
    })),
  ]).then(() => undefined).catch(error => { loading = undefined; throw error; });
  return loading;
}

// The per-user grant lives only in this picker interaction. It never becomes
// a shop credential or authorizes a background folder scan.
export async function chooseFiles(reference: boolean, multiple: boolean,
  manualPdf?: (file: File) => Promise<void>): Promise<Selection[]> {
  const types = manualPdf ? 'application/pdf' : fileTypes;
  const token = await new Promise<string>((resolve,reject) => {
    const failed = () => reject(new Error('Google Drive authorization cancelled or unavailable.'));
    google.accounts.oauth2.initTokenClient({
      client_id: client, scope: 'https://www.googleapis.com/auth/drive.file', include_granted_scopes: false,
      callback: result => result.access_token ? resolve(result.access_token) : failed(), error_callback: failed,
    }).requestAccessToken();
  });
  const docs = await new Promise<google.picker.DocumentObject[]>((resolve,reject) => {
    const picker = new google.picker.PickerBuilder().setDeveloperKey(key).setAppId(import.meta.env.VITE_GOOGLE_PICKER_APP_ID || client.split('-')[0])
      .setOAuthToken(token).setOrigin(location.origin).setSelectableMimeTypes(types)
      .addView(new google.picker.DocsView().setIncludeFolders(true).setMimeTypes(types))
      .addView(new google.picker.DocsView().setEnableDrives(true).setIncludeFolders(true).setMimeTypes(types))
      .setCallback(result => {
        if (result.action === google.picker.Action.PICKED) resolve(result.docs ?? []);
        if (result.action === google.picker.Action.CANCEL) resolve([]);
        if (result.action === google.picker.Action.ERROR) reject(new Error('Google Picker unavailable.'));
      });
    if (multiple) picker.enableFeature(google.picker.Feature.MULTISELECT_ENABLED).setMaxItems(25);
    picker.build().setVisible(true);
  });
  const result: Selection[] = [];
  for (const doc of docs) {
    if (!doc.name || !doc.mimeType) throw new Error("Drive file details unavailable.");
    if (manualPdf && doc.mimeType !== 'application/pdf') throw new Error('Choose PDF manuals.');
    const item = { name: doc.name, driveId: doc.id };
    if (reference) { result.push(item); continue; }
    const limit = manualPdf ? 25 : 10;
    if (Number(doc.sizeBytes) > limit * 1024 * 1024) throw new Error('Choose files up to ' + limit + ' MB each.');
    const response = await fetch('https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(doc.id) +
      '?alt=media&supportsAllDrives=true', { headers: { Authorization: 'Bearer ' + token }, cache: 'no-store' });
    if (!response.ok) throw new Error('Google Drive did not permit this download.');
    const file = new File([await response.blob()],doc.name,{ type: doc.mimeType });
    if (manualPdf) await manualPdf(file);
    else validateFile(file);
    result.push({ ...item, file });
  }
  return result;
}
