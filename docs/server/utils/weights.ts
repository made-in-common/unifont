import { nearestWeight } from '#shared/weights'

export { nearestWeight } from '#shared/weights'

const isRange = (weight: string) => weight.includes(' ')

/** A static cut in preference to the variable range, which is several times the size. */
export function specimenWeights(published: string[]) {
  const statics = published.filter(weight => !isRange(weight))
  return [statics.length ? nearestWeight(statics, 400) : published[0] ?? '400']
}

export function specimenSubsets(published: string[] | null | undefined) {
  if (!published?.length) {
    return ['latin']
  }
  return [published.includes('latin') ? 'latin' : published[0]!]
}

export function defaultWeights(published?: string[] | null) {
  if (!published?.length) {
    return ['400']
  }
  const ranges = published.filter(isRange).map((range) => {
    const [min, max] = range.split(/\s+/)
    return { min: Number(min), max: Number(max) }
  })
  return published.filter(weight => isRange(weight) || !ranges.some(({ min, max }) => min <= Number(weight) && Number(weight) <= max))
}
