export type WaypointId =
  | 'bedMount'
  | 'bedApproach'
  | 'foodStation'
  | 'waterStation'
  | 'hubWest'
  | 'hubCenter'
  | 'hubNorthWest'
  | 'treeSpot'
  | 'deskApproach'
  | 'deskSpot'
  | 'rugEdgeSpot'
  | 'rugSouth'
  | 'observeSpot'
  | 'sofaApproach'
  | 'sofaSpot'

export type PetClipName =
  | 'Sleep'
  | 'IdleSit'
  | 'IdleStand'
  | 'Walk'
  | 'EatDrink'
  | 'Take 001'

export type PetActivityId =
  | 'sleep'
  | 'eat'
  | 'drink'
  | 'sofa'
  | 'desk'
  | 'rug'
  | 'tree'
  | 'observe'

export interface Vec3Tuple {
  x: number
  y: number
  z: number
}

export interface PetWaypoint {
  id: WaypointId
  x: number
  y: number
  z: number
  yaw?: number
  elevated?: boolean
}

export interface PetActivitySpec {
  id: PetActivityId
  label: string
  statusText: string
  locationLabel: string
  waypointId: WaypointId
  yaw: number
  idleClip: PetClipName
  allowPlayBeat: boolean
  weight: number
}

export const CAT_PROFILE = {
  name: 'Lumi',
  coat: 'Pearl White',
  eyes: 'Emerald Green',
  sleepWindow: '21:00 – 09:00',
  activeWindow: '09:00 – 21:00',
} as const

// Normalized world scales verified from GLB bounding measurements
export const CAT_SCALE = 0.0145
export const CAT_BED_SCALE = 0.65
export const CAT_BED_CUSHION_SURFACE_Y = 0.064
export const FOOD_BOWL_SCALE = 11.0
export const WATER_BOWL_SCALE = 12.5

export const PET_STATION_PROPS = {
  bed: {
    file: '/models/pet/cat_bed.glb',
    position: [-3.75, 0, 2.6] as [number, number, number],
    rotationY: 0.65,
    scale: CAT_BED_SCALE,
  },
  foodBowl: {
    file: '/models/pet/food_bowl.glb',
    position: [-4.02, 0, 1.82] as [number, number, number],
    rotationY: 0,
    scale: FOOD_BOWL_SCALE,
  },
  waterBowl: {
    file: '/models/pet/water_bowl.glb',
    // Flipped 180deg around Y so the dispenser tank hugs the left wall and basin faces +X
    position: [-4.02, 0, 1.38] as [number, number, number],
    rotationY: Math.PI,
    scale: WATER_BOWL_SCALE,
  },
} as const

// Local forward of cat.glb is +X, so Three.js Y rotation atan2(-dz, dx) aims nose at (dx, dz).
export function yawFacingPoint(fromX: number, fromZ: number, toX: number, toZ: number): number {
  return Math.atan2(-(toZ - fromZ), toX - fromX)
}

export const PET_WAYPOINTS: Record<WaypointId, PetWaypoint> = {
  bedMount: {
    id: 'bedMount',
    x: -3.75,
    y: CAT_BED_CUSHION_SURFACE_Y,
    z: 2.6,
    yaw: -0.45,
    elevated: true,
  },
  bedApproach: {
    id: 'bedApproach',
    x: -3.2,
    y: 0,
    z: 2.45,
  },
  foodStation: {
    id: 'foodStation',
    x: -3.7,
    y: 0,
    z: 1.82,
    yaw: Math.PI, // Facing -X toward twin food bowls
  },
  waterStation: {
    id: 'waterStation',
    x: -3.7,
    y: 0,
    z: 1.38,
    yaw: Math.PI, // Facing -X toward water dispenser basin
  },
  hubWest: {
    id: 'hubWest',
    x: -2.2,
    y: 0,
    z: 1.2,
  },
  hubCenter: {
    id: 'hubCenter',
    x: -1.1,
    y: 0,
    z: -0.4,
  },
  hubNorthWest: {
    id: 'hubNorthWest',
    x: -2.35,
    y: 0,
    z: -2.1,
  },
  treeSpot: {
    id: 'treeSpot',
    x: -2.9,
    y: 0,
    z: -3.15,
    yaw: yawFacingPoint(-2.9, -3.15, -3.65, -3.6),
  },
  deskApproach: {
    id: 'deskApproach',
    x: -0.25,
    y: 0,
    z: -2.65,
  },
  deskSpot: {
    id: 'deskSpot',
    x: 0.45,
    y: 1.0,
    z: -3.28,
    yaw: yawFacingPoint(0.45, -3.28, 1.4, -2.2),
    elevated: true,
  },
  rugEdgeSpot: {
    id: 'rugEdgeSpot',
    x: 0.15,
    y: 0.025,
    z: 2.35,
    yaw: yawFacingPoint(0.15, 2.35, 1.0, 1.5),
  },
  rugSouth: {
    id: 'rugSouth',
    x: 1.45,
    y: 0.025,
    z: 2.58,
  },
  observeSpot: {
    id: 'observeSpot',
    x: 0.15,
    y: 0,
    z: -0.55,
    yaw: yawFacingPoint(0.15, -0.55, 1.2, 2.4),
  },
  sofaApproach: {
    id: 'sofaApproach',
    x: 2.35,
    y: 0.025,
    z: 1.85,
  },
  sofaSpot: {
    id: 'sofaSpot',
    x: 3.02,
    y: 0.65,
    z: 1.85,
    yaw: yawFacingPoint(3.02, 1.85, 0.8, 1.6),
    elevated: true,
  },
}

const PET_EDGE_LIST: ReadonlyArray<readonly [WaypointId, WaypointId, number?]> = [
  ['bedMount', 'bedApproach', 0.06],
  ['bedApproach', 'foodStation'],
  ['bedApproach', 'hubWest'],
  ['foodStation', 'waterStation'],
  ['foodStation', 'hubWest'],
  ['waterStation', 'hubWest'],
  ['hubWest', 'hubCenter'],
  ['hubWest', 'hubNorthWest'],
  ['hubWest', 'rugEdgeSpot'],
  ['rugEdgeSpot', 'rugSouth'],
  ['rugSouth', 'sofaApproach'],
  ['sofaApproach', 'sofaSpot', 0.22],
  ['hubCenter', 'observeSpot'],
  ['hubCenter', 'hubNorthWest'],
  ['hubNorthWest', 'treeSpot'],
  ['hubNorthWest', 'deskApproach'],
  ['observeSpot', 'deskApproach'],
  ['deskApproach', 'deskSpot', 0.28],
]

export interface WaypointEdge {
  to: WaypointId
  cost: number
  hopHeight: number
}

export const PET_GRAPH: Record<WaypointId, WaypointEdge[]> = (() => {
  const graph = Object.fromEntries(
    (Object.keys(PET_WAYPOINTS) as WaypointId[]).map((id) => [id, [] as WaypointEdge[]])
  ) as Record<WaypointId, WaypointEdge[]>

  for (const [a, b, hop = 0] of PET_EDGE_LIST) {
    const wa = PET_WAYPOINTS[a]
    const wb = PET_WAYPOINTS[b]
    const dist = Math.hypot(wb.x - wa.x, wb.y - wa.y, wb.z - wa.z)
    const hopPenalty = hop > 0 ? 0.35 : 0
    graph[a].push({ to: b, cost: dist + hopPenalty, hopHeight: hop })
    graph[b].push({ to: a, cost: dist + hopPenalty, hopHeight: hop })
  }
  return graph
})()

export function getSegmentHopHeight(a: WaypointId, b: WaypointId): number {
  const edge = PET_GRAPH[a].find((e) => e.to === b)
  return edge?.hopHeight ?? 0
}

/** Shortest-cost waypoint path along clear obstacle-free room nodes (never teleports). */
export function findWaypointPath(start: WaypointId, goal: WaypointId): WaypointId[] {
  if (start === goal) return []

  const dist = new Map<WaypointId, number>([[start, 0]])
  const prev = new Map<WaypointId, WaypointId>()
  const unvisited = new Set<WaypointId>(Object.keys(PET_WAYPOINTS) as WaypointId[])

  while (unvisited.size > 0) {
    let current: WaypointId | null = null
    let best = Infinity
    for (const id of unvisited) {
      const d = dist.get(id) ?? Infinity
      if (d < best) {
        best = d
        current = id
      }
    }
    if (!current || best === Infinity) break
    if (current === goal) break
    unvisited.delete(current)

    for (const edge of PET_GRAPH[current]) {
      if (!unvisited.has(edge.to)) continue
      const alt = best + edge.cost
      if (alt < (dist.get(edge.to) ?? Infinity)) {
        dist.set(edge.to, alt)
        prev.set(edge.to, current)
      }
    }
  }

  const path: WaypointId[] = []
  let cursor: WaypointId | undefined = goal
  while (cursor && cursor !== start) {
    path.unshift(cursor)
    cursor = prev.get(cursor)
  }
  return cursor === start ? path : []
}

export const PET_ACTIVITIES: Record<PetActivityId, PetActivitySpec> = {
  sleep: {
    id: 'sleep',
    label: 'Sleeping in Bed',
    statusText: 'Sleeping',
    locationLabel: 'Cat Bed (under Social Board)',
    waypointId: 'bedMount',
    yaw: PET_WAYPOINTS.bedMount.yaw ?? -0.45,
    idleClip: 'Sleep',
    allowPlayBeat: false,
    weight: 0,
  },
  eat: {
    id: 'eat',
    label: 'Eating Kibble',
    statusText: 'Active',
    locationLabel: 'Feeding Station',
    waypointId: 'foodStation',
    yaw: PET_WAYPOINTS.foodStation.yaw ?? Math.PI,
    idleClip: 'EatDrink',
    allowPlayBeat: false,
    weight: 1.0,
  },
  drink: {
    id: 'drink',
    label: 'Drinking Water',
    statusText: 'Active',
    locationLabel: 'Water Dispenser',
    waypointId: 'waterStation',
    yaw: PET_WAYPOINTS.waterStation.yaw ?? Math.PI,
    idleClip: 'EatDrink',
    allowPlayBeat: false,
    weight: 0.9,
  },
  sofa: {
    id: 'sofa',
    label: 'Lounging on Sofa',
    statusText: 'Resting',
    locationLabel: 'Lounge Sofa',
    waypointId: 'sofaSpot',
    yaw: PET_WAYPOINTS.sofaSpot.yaw ?? Math.PI,
    idleClip: 'IdleSit',
    allowPlayBeat: true,
    weight: 1.5,
  },
  desk: {
    id: 'desk',
    label: 'Keeping Watch at Desk',
    statusText: 'Active',
    locationLabel: 'Workstation Desk',
    waypointId: 'deskSpot',
    yaw: PET_WAYPOINTS.deskSpot.yaw ?? Math.PI * 0.35,
    idleClip: 'IdleSit',
    allowPlayBeat: true,
    weight: 1.4,
  },
  rug: {
    id: 'rug',
    label: 'Relaxing on Rug',
    statusText: 'Resting',
    locationLabel: 'Living Area Rug',
    waypointId: 'rugEdgeSpot',
    yaw: PET_WAYPOINTS.rugEdgeSpot.yaw ?? 0,
    idleClip: 'IdleSit',
    allowPlayBeat: true,
    weight: 1.3,
  },
  tree: {
    id: 'tree',
    label: 'Sniffing Indoor Plant',
    statusText: 'Active',
    locationLabel: 'Corner Indoor Tree',
    waypointId: 'treeSpot',
    yaw: PET_WAYPOINTS.treeSpot.yaw ?? Math.PI,
    idleClip: 'IdleStand',
    allowPlayBeat: false,
    weight: 0.85,
  },
  observe: {
    id: 'observe',
    label: 'Exploring Workspace',
    statusText: 'Active',
    locationLabel: 'Center Studio Floor',
    waypointId: 'observeSpot',
    yaw: PET_WAYPOINTS.observeSpot.yaw ?? 0,
    idleClip: 'IdleSit',
    allowPlayBeat: true,
    weight: 1.15,
  },
}

const DAYTIME_ACTIVITIES = Object.values(PET_ACTIVITIES).filter((a) => a.weight > 0)

/** Selects a weighted daytime activity without repeating the current station immediately. */
export function pickWeightedNextActivity(
  previous: PetActivityId | null,
  randomFn: () => number = Math.random
): PetActivityId {
  const candidates = DAYTIME_ACTIVITIES.filter((a) => a.id !== previous)
  const pool = candidates.length > 0 ? candidates : DAYTIME_ACTIVITIES
  const totalWeight = pool.reduce((sum, item) => sum + item.weight, 0)
  const target = Math.max(0, Math.min(0.9999999, randomFn())) * totalWeight

  let acc = 0
  for (const item of pool) {
    acc += item.weight
    if (target <= acc) return item.id
  }
  return pool[pool.length - 1].id
}

