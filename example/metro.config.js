// Lets the example use the SDK from the folder above (file:..) without publishing it.
const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const config = getDefaultConfig(__dirname);
const sdk = path.resolve(__dirname, '..');
config.watchFolders = [sdk];
config.resolver.nodeModulesPaths = [path.resolve(__dirname, 'node_modules')];
config.resolver.disableHierarchicalLookup = true;
module.exports = config;
