import { describe, expect, it } from 'vitest'
import { defaultWeights } from '../../server/utils/weights'

describe('defaultWeights', () => {
  it('should leave a list of discrete weights untouched', () => {
    expect(defaultWeights(['400', '700'])).toEqual(['400', '700'])
  })

  it('should leave a lone variable range untouched', () => {
    expect(defaultWeights(['200 800'])).toEqual(['200 800'])
  })

  it('should keep only the range when it covers all discrete weights', () => {
    expect(defaultWeights(['200', '400', '700', '200 800'])).toEqual(['200 800'])
  })

  it('should keep a discrete weight outside the range', () => {
    expect(defaultWeights(['100 400', '700'])).toEqual(['100 400', '700'])
  })

  it('should keep all ranges and weights between them', () => {
    expect(defaultWeights(['100 400', '400', '500', '700 900', '900'])).toEqual(['100 400', '500', '700 900'])
  })

  it('should use 400 when the provider reports no weights', () => {
    expect(defaultWeights([])).toEqual(['400'])
    expect(defaultWeights(undefined)).toEqual(['400'])
  })
})
