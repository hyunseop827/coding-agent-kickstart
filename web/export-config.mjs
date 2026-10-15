import {normalizeConfig} from './package.mjs';

/** Downloading settings is entirely local. Reporting is an explicit optional addition. */
export function configurationForDownload(config,{includeWebRecords=false}={}) {
  const result=normalizeConfig(config);
  if(!includeWebRecords)delete result.reporting;
  return result;
}
