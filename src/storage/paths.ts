import { homedir } from 'node:os';
import { join } from 'node:path';

export const BOONE_HOME = join(homedir(), '.boone');
export const PACKS_DIR = join(BOONE_HOME, 'packs');
export const GRAPH_INDEX_PATH = join(BOONE_HOME, 'graph_index.json');
export const CACHE_PATH = join(BOONE_HOME, 'cache.json');
export const SETTINGS_PATH = join(BOONE_HOME, 'settings.json');
