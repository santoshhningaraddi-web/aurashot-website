import { TetherFolderAdapter } from './TetherFolderAdapter.js';
import { DigiCamControlAdapter } from './DigiCamControlAdapter.js';
import { GPhoto2Adapter } from './GPhoto2Adapter.js';
import { SimulatedCameraAdapter } from './SimulatedCameraAdapter.js';

export function createCameraAdapter(type, config = {}) {
  switch (type) {
    case 'digicamcontrol':
      return new DigiCamControlAdapter(config);
    case 'gphoto2':
      return new GPhoto2Adapter(config);
    case 'simulator':
      return new SimulatedCameraAdapter(config);
    case 'tether-folder':
    default:
      return new TetherFolderAdapter(config);
  }
}
