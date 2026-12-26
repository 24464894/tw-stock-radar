import base from './playwright.config.mjs';
export default { ...base, testMatch: 'tmp-shots.mjs', retries: 0, projects: base.projects.map(p => ({ ...p, grep: undefined })).filter(p => p.name !== 'english-phone') };
