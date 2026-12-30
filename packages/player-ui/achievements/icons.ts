import exploration from './exploration.png?url'
import collection from './collection.png?url'
import './icons.css'

// Source rectangles in the two 1254 px atlases. Keys match saved awards, independent of sort order.
type Sprite = [sheet: string, left: number, top: number, right: number, bottom: number]
const atlasSize = 1254
const icons = new Map<string, Sprite>([
  ['start1', [exploration, 28, 49, 258, 258]],
  ['games3', [exploration, 285, 24, 499, 274]],
  ['games10', [exploration, 508, 43, 748, 267]],
  ['games50', [exploration, 767, 24, 981, 280]],
  ['games100', [exploration, 991, 41, 1254, 275]],
  ['systems2', [exploration, 10, 321, 263, 522]],
  ['systems4', [exploration, 265, 282, 504, 523]],
  ['systems6', [exploration, 525, 274, 731, 534]],
  ['hours1', [exploration, 746, 286, 1004, 537]],
  ['hours10', [exploration, 1036, 282, 1216, 539]],
  ['hours100', [exploration, 5, 541, 249, 761]],
  ['hours1000', [exploration, 249, 528, 521, 764]],
  ['loyal1', [exploration, 523, 545, 729, 766]],
  ['loyal10', [exploration, 731, 538, 1002, 761]],
  ['loyal50', [exploration, 1008, 544, 1247, 762]],
  ['loyal100', [exploration, 6, 800, 261, 958]],
  ['days3', [exploration, 262, 764, 483, 988]],
  ['days30', [exploration, 510, 767, 732, 980]],
  ['days100', [exploration, 742, 764, 986, 980]],
  ['days365', [exploration, 987, 777, 1254, 976]],
  ['streak3', [exploration, 16, 980, 232, 1229]],
  ['streak7', [exploration, 234, 1014, 493, 1199]],
  ['streak14', [exploration, 494, 985, 733, 1228]],
  ['streak30', [exploration, 735, 981, 1006, 1243]],
  ['fav1', [exploration, 1034, 989, 1227, 1228]],
  ['fav10', [collection, 20, 28, 247, 266]],
  ['fav50', [collection, 262, 31, 503, 263]],
  ['finish1', [collection, 509, 37, 736, 262]],
  ['finish5', [collection, 752, 25, 988, 269]],
  ['finish20', [collection, 991, 36, 1239, 264]],
  ['review1', [collection, 27, 288, 240, 518]],
  ['review5', [collection, 275, 282, 482, 519]],
  ['review20', [collection, 508, 283, 742, 532]],
  ['quest1', [collection, 754, 287, 986, 523]],
  ['quest10', [collection, 999, 279, 1229, 529]],
  ['quest50', [collection, 26, 538, 237, 775]],
  ['quest100', [collection, 254, 536, 500, 765]],
  ['return1', [collection, 500, 537, 746, 762]],
  ['nes1', [collection, 749, 570, 986, 748]],
  ['nes60', [collection, 990, 536, 1242, 762]],
  ['arcade1', [collection, 21, 780, 242, 1005]],
  ['arcade60', [collection, 251, 779, 502, 1002]],
  ['gba1', [collection, 510, 764, 713, 1004]],
  ['gba60', [collection, 724, 782, 988, 987]],
  ['sfc1', [collection, 990, 800, 1244, 970]],
  ['sfc60', [collection, 3, 1012, 263, 1233]],
  ['ps11', [collection, 264, 1019, 481, 1241]],
  ['ps160', [collection, 481, 1015, 729, 1227]],
  ['psp1', [collection, 731, 1054, 987, 1220]],
  ['psp60', [collection, 987, 1019, 1245, 1216]],
])

export function iconStyle(id: string) {
  const sprite = icons.get(id)
  if (!sprite) return {}
  const [sheet, x, y, right, bottom] = sprite
  const w = right - x
  const h = bottom - y
  const side = Math.max(w, h)
  return {
    '--icon-image': `url("${sheet}")`,
    '--icon-width': `${100 * w / side}%`,
    '--icon-height': `${100 * h / side}%`,
    '--icon-size': `${100 * atlasSize / w}% ${100 * atlasSize / h}%`,
    '--icon-position': `${100 * x / (atlasSize - w)}% ${100 * y / (atlasSize - h)}%`,
  }
}
