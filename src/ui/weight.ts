import { riderSettings } from './settings.ts'
import { state } from './state.ts'

/** The weight the rider entered, in kg. The made-up riders weigh 70 kg. */
export const riderWeight = () => riderSettings(state.source.id).weight ?? (state.source.own ? undefined : 70)
