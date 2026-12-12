# Lighting in the 3D view

How daylight and room lights are worked out in the 3D view, and why it is done this way. It began as a proof of concept, and was tuned with the user on a phone up to 2026-12-12. Planned work is in todo.md.

The view starts with simple, even lighting. "Sun and shadows" in the lighting panel (`src/graphics3d/LightingPanel.tsx`) turns on what is described here, for a date and time at the plan's georeference, or near the middle of New Zealand without one. These settings aren't saved in the plan.

## How it works

Light is in physical units: lux for the sun and sky, and lumens for room lights. A surface adds up three parts, which the panel can show on their own:

- **Sun:** one light with shadows, dimmer and redder near the horizon (`sun.ts`, `lighting.ts`).
- **Sky:** worked out once for a plan, as the time of day only scales it (`skyBake.ts`). The plan is drawn from 512 directions over the sky and the ground, as depth pictures, and points on a 20cm grid add up the directions they can see, separately for each of the six ways a surface can face. Each surface blends the points around a spot 15cm in front of it. This takes a few milliseconds of each frame until it is done, and the light so far is shown meanwhile.
- **Bounce:** light reflected around the rooms. Each room's amount is estimated as a whole, from its windows and its light (`bounce.ts`), and then spread over a 20cm grid on each level, through openings but not walls (`spread.ts`). It is spread again whenever the light changes.

"Room lights on" adds a light below the middle of each ceiling, without shadows, for the eight rooms nearest the camera. The exposure adapts to whether the camera is in a room or outdoors.

## Decisions

- **Light carries on through doorways.** Giving each room one value for bounce light made a hard line across the floor where rooms meet. Fading between the two values near the doorway still looked wrong, as light reaches both sides of the line alike. Spreading it as a field has no line to hide. A closed room keeps exactly its own estimate, and rooms joined by an opening share light, falling off over about 1.5m (`SPREAD_METRES`, chosen by eye).
- **Points in another room count only if the way to them goes through an opening** (`bounceWay` in `bounce.ts`), for both sky and bounce. Openings down to the floor and virtual walls are ways through. An earlier version faded this out near an opening's sides, which left a line at each jamb. Points under the floor never count, as they made a dark line across doorways.
- **The sky's points are smoothed once they are all in:** each is averaged twice with those around it that it has a way to. A point far from a window sees few of the directions, so neighbours differed enough to look blotchy. Points that see nothing at all are inside walls, and are left out.
- **512 directions, not 2048.** With smoothing, the user couldn't tell the difference, and the work is a quarter. 2048 took about 16 seconds on the user's phone.
- **No bounce grid.** Working out bounce light point by point, like the sky's, was tried and dropped: moving around was sluggish while it was worked out, shadows weren't notably better, and the lines at doorways remained. It is kept on the `grid-bounce` branch.
- **Seen from outside, the house is brightened all alike,** part of the way to how it would look from inside. Brightening each room by its own amount also made lines between rooms.
- **Bounce strength starts at 30%** of the estimate, which assumes that nothing in the rooms absorbs light.

## Known limits

- Bounce light is the same at every height in a room, and has no shadows. The wall above a door doesn't hold back its spread.
- Bounce light passes a closed door as if it were open. Sky light doesn't, as the door is in the depth pictures.
- Room lights have no shadows, so their direct light can reach into the next room.
- The sky is worked out again from the start after each change to the plan.
- Smoothing softens shading near windows and corners a little, and runs in one go, which may make a brief hitch.
- A faint pale patch can show low on an open door, near its hinges.
