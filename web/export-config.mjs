import {normalizeConfig} from './package.mjs';
import {WEB_RECORDS_AVAILABLE} from './features.mjs';

/** Downloading settings is entirely local. Reporting is an explicit optional addition,
 * and only while the stage-2 web records feature is available (features.mjs). */
export function configurationForDownload(config,{includeWebRecords=false,webRecordsAvailable=WEB_RECORDS_AVAILABLE}={}) {
  const result=normalizeConfig(config);
  if(!webRecordsAvailable||!includeWebRecords)delete result.reporting;
  return result;
}
