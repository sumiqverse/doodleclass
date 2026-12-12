// Frozen before incremental accounting: preserves the exact selection/budget oracle.
import {learningPreferencesSchema,LIMITS,type LessonSession,type SceneEntity,type SourceExcerpt,type LearnerEvidence} from '../../packages/protocol/src/index';
import {experimentObservationSchema,type ExperimentObservation} from '../../packages/protocol/src/experiment-observation';
const MAX_CONTEXT_BYTES=64*1024;
export function referenceBuildLessonContext(session: LessonSession, request: string, selectedIds: string[] = [], evidence: SourceExcerpt[] = [], experimentObservation?: ExperimentObservation): string {
  if (request.length > LIMITS.learnerRequestChars) throw new Error(`Keep your question within ${LIMITS.learnerRequestChars.toLocaleString('en-US')} characters.`)
  const observation = experimentObservation === undefined ? undefined : experimentObservationSchema.parse(experimentObservation)
  if (observation && (!session.simulation || session.simulation.artifact.id !== observation.artifactId || session.simulation.tick !== observation.tick)) throw new Error('The observation does not match the committed experiment. Pause, save and ask again.')
  const simulation = session.simulation?.artifact
  const experimentMetadata = simulation ? {
    id: simulation.id, title: simulation.title.slice(0, 160),
    assumptions: observation ? simulation.assumptions : simulation.assumptions.slice(0, 8).map(text => text.slice(0, 200)), validation: simulation.validation,
    controls: simulation.controls.map(({ id, label, type, unit, min, max }) => ({ id, label, type, ...(unit ? { unit } : {}), ...(min === undefined ? {} : { min }), ...(max === undefined ? {} : { max }) }))
  } : undefined
  const context = {
    topic: session.topic.slice(0, 300), learnerRequest: request, experimentObservation: observation,
    ...(session.learningPreferences?{learningPreferences:learningPreferencesSchema.parse(session.learningPreferences)}:{}),
    selectedObjects: [] as Array<Record<string, unknown>>, visibleScene: [] as Array<Record<string, unknown>>,
    controls: Object.create(null) as Record<string, number | boolean | string>,
    recentConversation: [] as Array<{ role: string; text: string }>, experiments: [] as Array<Record<string, unknown>>,
    currentConcept: undefined as unknown, learningProgress: undefined as unknown, sourceEvidence: [] as SourceExcerpt[], learnerEvidence: [] as LearnerEvidence[],
    omittedObjects: session.scene.length, contextTruncated: false,
    guidance: 'Only acknowledged visible scene and heard conversation are included. Geometry is summarized. Continue from what is visible; change strategy after confusion. Refer to selected objects by their IDs.' + (observation ? ' experimentObservation is the authoritative saved experiment at its exact committed tick and controls. Numeric measurements absent from it are unavailable, never zero or inferred. Preserve illustrative/unresolved validation honestly; only quantitative_checked is checked. Explain units and simplifying assumptions from the experiment metadata. Answer the learner’s requested depth using this observed state, never guest state/source or older renderer values.' : '')
  }
  const encoder = new TextEncoder()
  const fits = () => encoder.encode(JSON.stringify(context)).byteLength <= MAX_CONTEXT_BYTES
  const append = <T>(target: T[], value: T) => { target.push(value); if (!fits()) { target.pop(); context.contextTruncated = true; return false } return true }
  // Required observation and its exact supplied grounding precede all optional history.
  if (observation) {
    context.sourceEvidence = structuredClone(evidence)
    if (experimentMetadata) context.experiments.push(experimentMetadata)
    if (!fits()) throw new Error('The current experiment observation, assumptions and required source evidence cannot fit together. Narrow the question or select fewer source pages and ask again.')
  }
  if (session.plan) {
    const concept = session.plan.concepts.find(item => item.id === session.learningProgress?.activeConceptId) ?? session.plan.concepts[0]
    context.currentConcept = { planId: session.plan.id, planVersion: session.plan.version, ...concept }
    context.learningProgress = session.learningProgress
    if (!fits()) { context.currentConcept = { id: concept.id, title: concept.title }; context.learningProgress = { status: session.learningProgress?.status }; context.contextTruncated = true }
    if (!fits()) { context.currentConcept = undefined; context.learningProgress = undefined; context.contextTruncated = true }
  }
  if (!observation) for (const excerpt of evidence) append(context.sourceEvidence, excerpt)
  for (const record of (session.learnerEvidence??[]).slice(-8)) append(context.learnerEvidence, record)
  const summarize = (entity: SceneEntity): Record<string, unknown> => {
    const { points, text, label, semanticRole, ...base } = entity
    return { ...base, ...(text ? { text: text.slice(0, 320) } : {}), ...(label ? { label: label.slice(0, 160) } : {}), ...(semanticRole ? { semanticRole: semanticRole.slice(0, 120) } : {}), ...(points ? { pointCount: Math.floor(points.length / 2) } : {}) }
  }
  const selectedSet = new Set(selectedIds.slice(0, 32))
  const selected = session.scene.filter(entity => selectedSet.has(entity.id)).slice(0, 32)
  for (const entity of selected) append(context.selectedObjects, summarize(entity))
  for (const [id, value] of Object.entries(observation?.controls ?? session.controls).slice(0, 32)) {
    context.controls[id.slice(0, 160)] = typeof value === 'string' ? value.slice(0, 200) : value
    if (!fits()) { delete context.controls[id.slice(0, 160)]; context.contextTruncated = true }
  }
  if (!observation && experimentMetadata) append(context.experiments, experimentMetadata)
  // Prepared beats are not evidence of what the learner has seen/heard. Only presentation-acknowledged messages and scene enter context.
  for (const message of session.messages.slice(-14).reverse()) append(context.recentConversation, { role: message.role, text: message.text.slice(0, 1000) })
  context.recentConversation.reverse()
  const visible = session.scene.filter(entity => !selectedSet.has(entity.id))
  for (const entity of visible.slice(0, 180)) append(context.visibleScene, summarize(entity))
  context.omittedObjects = Math.max(0, session.scene.length - context.selectedObjects.length - context.visibleScene.length)
  if (context.omittedObjects || session.messages.length > 14) context.contextTruncated = true
  return JSON.stringify(context)
}

