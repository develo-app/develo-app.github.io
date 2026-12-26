// The short clips on the Help page. Each has a film and a still picture in public/clips, made from made-up rides on real roads.
export interface Clip { file: string; name: string; text: string; shape: [width: number, height: number] }
export interface ClipGroup { name: string; links: ['climbs' | 'plan' | 'better', string][]; tall?: boolean; clips: Clip[] }

export const CLIPS: ClipGroup[] = [
  { name: 'Climbs', links: [['climbs', 'Open Climbs']], clips: [
    { file: 'race', name: 'Replay two attempts', shape: [1350, 920], text: 'Open a climb, pick two attempts under Compare rides, and select Play. The markers and the power lines share one clock.' },
    { file: 'share', name: 'Share a picture', shape: [1200, 936], text: 'Select Share on a climb and choose a shape. Turn on Place to add the name and the real hills. The date and power are hidden until you turn them on.' },
    { file: 'terrain', name: 'See the real terrain', shape: [1080, 580], text: 'On a climb you rode outdoors, select Show the real terrain. The drawn hills give way to the real land, with towns, peaks, and roads.' },
    { file: 'follow', name: 'Follow the riders', shape: [1200, 576], text: 'Select Follow above the picture, then Play. Overview brings the whole climb back.' },
    { file: 'sections', name: 'Find where you gained time', shape: [1350, 772], text: 'Select a section under Time gained and lost, then Replay section. Both clocks start at zero on that stretch.' },
    { file: 'pacing', name: 'Try another pacing', shape: [1350, 772], text: 'Select Try pacing and move the slider, or enter a target time. Then replay your ride against the estimate.' },
  ] },
  { name: 'Posters', links: [['climbs', 'Open Climbs']], tall: true, clips: [
    { file: 'poster-turn', name: 'Turn the mountain', shape: [720, 960], text: 'Select Make a poster on a climb you rode outdoors, then drag the picture. Scroll or pinch to zoom.' },
    { file: 'poster-colors', name: 'Choose the colors', shape: [720, 960], text: 'There are eight sets under Colors. The files for print are 18 by 24 inches.' },
  ] },
  { name: 'Plan and fitness', links: [['plan', 'Open Plan'], ['better', 'Open Fitness progress']], clips: [
    { file: 'plan', name: 'Move a workout', shape: [1350, 772], text: 'Drag a ride to another day and select Apply move. The Move a ride button does the same.' },
    { file: 'fitness', name: 'Look back week by week', shape: [1350, 1120], text: 'Point at a dot to see the power of that week. Select one of the six measures for its history.' },
  ] },
]
