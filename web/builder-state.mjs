import {normalizeConfig, validateConfig} from './package.mjs';
import {createDisabledHandoff} from './handoff-model.mjs';

// A new form starts with user-authored documents, without a built-in preset.
export function createBlankWorkflow(id = 'my-workflow') {
  return {id, name:'', description:'', commonInstructions:'', steps:'', primaryAgent:'A', handoff:createDisabledHandoff(), agents:[
    {id:'A', enabled:true, cli:'claude', editMode:'configured', role:'', instructions:''},
    {id:'B', enabled:true, cli:'codex', editMode:'configured', role:'', instructions:''},
  ]};
}

export function createBuilderDefaults() {
  const workflow = createBlankWorkflow();
  return {schemaVersion:2, project:{name:'', context:''}, defaultWorkflowId:workflow.id, workflows:[workflow]};
}

// Incomplete drafts can be backed up and restored. Required text and an unfinished
// handoff are checked again against the real configuration before any ZIP export.
export function restoreBuilderConfig(input) {
  const config = normalizeConfig(input);
  const probe = structuredClone(config);
  if (!probe.project.name.trim()) probe.project.name = 'draft';
  for (const workflow of probe.workflows) {
    if (!workflow.name.trim()) workflow.name = 'draft';
    if (!workflow.steps.trim()) workflow.steps = 'draft';
    workflow.handoff = createDisabledHandoff();
    for (const agent of workflow.agents) {
      if (!agent.role.trim()) agent.role = 'draft';
      if (!agent.instructions.trim()) agent.instructions = 'draft';
    }
  }
  const errors = validateConfig(probe);
  if (errors.length) throw new Error(errors[0]);
  return config;
}
