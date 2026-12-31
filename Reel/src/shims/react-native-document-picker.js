import { savePickedFile } from './react-native-fs.js';

export const types = { audio: 'audio/*', allFiles: '*/*' };
export const isCancel = (err) => err?.code === 'DOCUMENT_PICKER_CANCELED' || err?.name === 'AbortError';

async function pick({ allowMultiSelection = true, type } = {}) {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = !!allowMultiSelection;
    if (type === types.audio || (Array.isArray(type) && type.includes(types.audio))) input.accept = 'audio/*,*/*';
    else if (typeof type === 'string') input.accept = type;
    input.onchange = async () => {
      const files = Array.from(input.files || []);
      if (!files.length) { reject(Object.assign(new Error('cancel'), { code: 'DOCUMENT_PICKER_CANCELED' })); return; }
      const out = await Promise.all(files.map(async (f) => {
        const p = await savePickedFile(f, f.name);
        return { uri: p, name: f.name, size: f.size, type: f.type, fileCopyUri: p, path: p, _file: f };
      }));
      resolve(out);
    };
    input.oncancel = () => reject(Object.assign(new Error('cancel'), { code: 'DOCUMENT_PICKER_CANCELED' }));
    input.click();
  });
}

async function pickDirectory() {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.webkitdirectory = true;
    input.onchange = async () => {
      const files = Array.from(input.files || []).filter((f) => /audio|mp3|m4a|mp4|flac|opus|ogg|wav|aac|oga|aiff?/i.test(f.type || f.name));
      if (!files.length) { reject(Object.assign(new Error('cancel'), { code: 'DOCUMENT_PICKER_CANCELED' })); return; }
      const out = await Promise.all(files.map(async (f) => {
        const p = await savePickedFile(f, f.name);
        return { uri: p, name: f.name, size: f.size, type: f.type, fileCopyUri: p, path: p, _file: f };
      }));
      resolve({ uri: 'reel-directory', files: out });
    };
    input.oncancel = () => reject(Object.assign(new Error('cancel'), { code: 'DOCUMENT_PICKER_CANCELED' }));
    input.click();
  });
}

export default {
  pick,
  pickSingle: async (opts) => (await pick({ ...opts, allowMultiSelection: false }))[0],
  pickDirectory,
  types,
  isCancel,
};
