import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readStick, readTouchOptions } from '../packages/player-ui/touchStick.ts'
import { readTouchControl } from '../packages/player-ui/touchLayout.ts'

const options = readTouchOptions()
function push(angle, previous = -1, settings = options) {
  const theta = angle * Math.PI / 180
  return readStick(40 * Math.cos(theta), 40 * Math.sin(theta), 144, settings, previous, false)
}

test('eight directions wrap at the positive X axis', () => {
  const expected = ['right', 'right down', 'down', 'down left', 'left', 'left up', 'up', 'up right']
  expected.forEach((direction, index) => {
    assert.equal(push(index * 45).directions.join(' '), direction)
  })
})
test('sector and center hysteresis suppress jitter without delaying reversals', () => {
  assert.equal(push(25, 0).sector, 0)
  assert.equal(push(-25, 0).sector, 0)
  assert.equal(push(20, 1).sector, 1)
  assert.equal(push(28, 0).sector, 1)
  assert.equal(push(180, 0).sector, 4)
  assert.equal(push(25, 0, { ...options, stabilize: false }).sector, 1)
  assert.equal(readStick(13, 0, 100, options, -1, false).sector, -1)
  assert.equal(readStick(13, 0, 100, options, 0, false).sector, 0)
  assert.equal(readStick(11, 0, 100, options, 0, false).sector, -1)
})
test('PSP analog retains small motions and limits diagonal travel to a unit circle', () => {
  const small = readStick(9, 0, 100, options, -1, true)
  assert.equal(small.x, 0.25)
  assert.deepEqual(small.directions, [])
  const { x, y } = readStick(-300, 400, 100, options, -1, true)
  assert.deepEqual([x, y], [-0.6, 0.8])
})
test('saved controls preserve legacy sizes and reject invalid coordinates', () => {
  assert.equal(readTouchControl({ x: 0.5, y: 0.5, legacySize: true }).legacySize, true)
  assert.equal(readTouchControl({ x: NaN, y: 0.5 }), undefined)
  assert.equal(readTouchOptions({ portrait: -10 }).portrait, 20)
  assert.equal(readTouchOptions({ deadZone: Infinity }).deadZone, 14)
})
