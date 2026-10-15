import {normalizeConfig} from './package.mjs';
import {createDisabledHandoff} from './handoff-model.mjs';
import {WEB_RECORDS_AVAILABLE, AUTO_HANDOFF_AVAILABLE} from './features.mjs';

/** The JSON configuration backup. Reporting (web records) is a stage-2 connection to a
 * record server: it is kept only while that feature is available and explicitly
 * selected. Every authored setting stays, including an automatic handoff stage graph
 * that the stage-1 page hides: it is the user's work content, not a secret, and
 * stage 2 restores it from the backup (features.mjs). */
export function configurationForBackup(config,{includeWebRecords=false,webRecordsAvailable=WEB_RECORDS_AVAILABLE}={}) {
  const result=normalizeConfig(config);
  if(!webRecordsAvailable||!includeWebRecords)delete result.reporting;
  return result;
}

/** Downloading settings is entirely local. Reporting is an explicit optional addition,
 * and only while the stage-2 web records feature is available. While automatic
 * handoff is a stage-2 feature, the ZIP and its preview give every workflow the
 * default disabled handoff, whatever the saved configuration or restored backup
 * selected; hidden stage settings neither reach the ZIP nor block the download.
 * The input is never modified. */
export function configurationForDownload(config,{autoHandoffAvailable=AUTO_HANDOFF_AVAILABLE,...options}={}) {
  const result=configurationForBackup(config,options);
  if(!autoHandoffAvailable)for(const workflow of result.workflows)workflow.handoff=createDisabledHandoff();
  return result;
}
