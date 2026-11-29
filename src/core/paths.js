'use strict';
const path = require('path');

/** All on-disk locations, rooted at one data directory. */
function makePaths(root) {
  return {
    root,
    versions: path.join(root, 'versions'),
    libraries: path.join(root, 'libraries'),
    assets: path.join(root, 'assets'),
    runtimes: path.join(root, 'runtimes'),
    instances: path.join(root, 'instances'),
    cache: path.join(root, 'cache'),
    settings: path.join(root, 'settings.json'),
    versionDir: (id) => path.join(root, 'versions', id),
    versionJson: (id) => path.join(root, 'versions', id, `${id}.json`),
    versionJar: (id) => path.join(root, 'versions', id, `${id}.jar`),
    natives: (id) => path.join(root, 'versions', id, 'natives'),
    instance: (id) => path.join(root, 'instances', id),
  };
}

/** "group:artifact:version[:classifier]" → relative maven path. */
function mavenPath(name, classifierOverride) {
  const [coords, ext = 'jar'] = name.split('@');
  const [group, artifact, version, classifier] = coords.split(':');
  const cls = classifierOverride || classifier;
  const file = `${artifact}-${version}${cls ? `-${cls}` : ''}.${ext}`;
  return path.posix.join(...group.split('.'), artifact, version, file);
}

module.exports = { makePaths, mavenPath };
