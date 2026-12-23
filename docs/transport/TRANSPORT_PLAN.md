# Transport tracking (roadmap module 46)

Agreed with the owner on 2026-12-23. For schools that run their own vans.

## What it does

- **Routes** (set up on a computer by owners, admins and centre admins): vehicle number, driver and
  attendant with phone numbers, the stops in order (each placed by clicking the map or pasting
  `lat, lng`, with a pickup and a drop time), and which child gets on at which stop. A child rides
  one route.
- **Trips** (run on the staff phone by the attendant: teachers and reception can): pick the route and
  the way (to school / to home) and start. While the trip screen is open the phone sends its GPS
  position every 15 s and holds the screen awake. Each child is marked *on the van*, *dropped* or
  *not travelling*. A to-school trip ended at school drops everyone still on board there. A to-home
  trip will not end while a child is still marked on board (it can be forced).
- **Parents** get a push when their child gets on and off, and one when the van is about 5 minutes
  (1.5 km straight line) from their stop. `/parent-transport` shows the route, their own stop and
  times, the driver and attendant to call, today's trip status, and the van on a map while the trip
  runs (refreshed every 15 s). Never another child's name or stop.
- **Today** tab on the desktop page: the day's trips with the van, its path and who is on board.

## Limits, said plainly

- No GPS hardware: the van's position is the attendant's phone. The staff app is a web app, so a
  locked phone stops sending. Parents see "not updating since …" after 2 minutes.
- Not linked to fees: billing's existing transport fee plan stays the way schools charge.

## Data

| Collection | Key fields |
|---|---|
| `transportRoutes/{id}` | schoolId, name, vehicleNumber, driver/attendant name+phone, stops `[{ id, name, landmark, lat, lng, pickupTime, dropTime }]`, riders `[{ studentId, stopId }]` |
| `transportTrips/{id}` | schoolId, routeId, direction, date, status, lastLocation, trail `[{ lat, lng, t }]` (last 300), stops (as at start), riders `[{ studentId, name, stopId, status, at }]`, nearNotified |

Trail points are objects: Firestore refuses arrays inside arrays.

## API

Staff (`staffOnly` + `authorizeRoute("transport")`): `/api/transport/meta`, `routes` (CRUD),
`trips` (list by date, get, start), `trips/:id/location`, `trips/:id/riders/:studentId`,
`trips/:id/end`. Setting up needs `transport.create/edit`, removing `transport.delete`, running a
trip `transport.mark`. Parent: `GET /api/parent/transport?studentId=`.

Parent alert types: `transport_boarded`, `transport_dropped`, `transport_near_stop`, in English,
Hindi, Marathi and Gujarati (`locales/notifications/*.json`).

## Roles

`transport` in `roleService.SYSTEM_ROLES` and `seedEmulator.js`: admin / center_owner /
center_admin `view+create+edit+delete+mark`; teacher and reception `view+mark`.
**Production needs** `node scripts/grantTransportRbac.js --confirm` (dry run first) for existing role
documents.

## Maps

Leaflet 1.9 with OpenStreetMap tiles (attribution shown). Fine at one school's volume; a heavier
rollout should move to a tile provider with a key.
