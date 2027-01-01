import { GET } from '../api/document-reader';
import { localAssetRoute } from './local-asset-route';

export function documentOcrAssets() {
  return localAssetRoute('/document-ocr', GET);
}
