# Lighting in the 3D view

How daylight and room lights are worked out in the 3D view, and why it is done this way. It was tuned with the user on a phone up to 2026-12-14. Planned work is in todo.md.

The view opens with "Realistic lighting" on, which is what is described here (2026-12-15; before then it opened with simple lighting). Turning it off in the lighting panel (`LightingPanel.tsx`) gives simple, even lighting. The light is for a date and time at the plan's georeference, or near the middle of New Zealand without one. These settings are kept while switching to the 2D plan and back, but aren't saved in the plan. The files named here are in `src/graphics3d/lighting/`, except `shaderPatch.ts`, which the plan's geometry uses too.

## How it works

Light is in physical units: lux for the sun and sky, and lumens for room lights. A surface adds up three parts, which the panel can show on their own:

- **Sun:** one light with shadows, dimmer and redder near the horizon (`sun.ts`, `daylight.ts`).
- **Sky:** worked out once for a plan, as the time of day only scales it (`skyLight.ts`). The plan is drawn from 512 directions over the sky and the ground, as depth pictures, and points on a 20cm grid add up the directions they can see, separately for each of the six ways a surface can face. Each surface blends the points around a spot 15cm in front of it. This takes a few milliseconds of each frame until it is done, and the light so far is shown meanwhile.
- **Bounce:** light that has reflected off other surfaces first. Each room's amount is estimated as a whole, from its windows and its light (`bounce.ts`), and then spread over a 20cm grid on each level, through openings but not walls (`bounceSpread.ts`). It is spread again whenever the light changes.

"Room lights on" adds a light just below each room's ceiling, where its label is (`roomLights.ts`). That is the point furthest from the walls unless the label has been moved; a label moved outside its room is ignored. This stands in until lights are part of the plan. Every room's is on at once: shaders go through them all and skip those out of reach or behind a surface (`surfaceLight.ts`), as three's own lights each add work to every pixel, which had limited them to the eight rooms nearest the camera. Their shadows are worked out once for a plan, like the sky: the plan is drawn from each light in five directions, as depth pictures side by side in one texture (`roomLightShadows.ts`). Until that is done, a second or so after the lights are first turned on, they have no shadows and don't reach as far.

The exposure adapts to what is in view, like an eye or a camera (`exposure.ts`). Five times a second, the drawn picture is shrunk on the GPU and its brightness read back, leaving out the sky, whose colour is fixed, and counting the middle most. Undoing the tone mapping and the exposure it was drawn with gives how bright the view really is.

The panel has controls for finding the right settings by eye. Exposure can be automatic, with an adjustment and a speed, or set by hand, when it never changes; 0 is what suits a living room by day, and each 1 up is twice as bright. The parts of the light, the bounce strength and the frame times are there for refining the lighting later.

`lighting.ts` brings the parts together, and `surfaceLight.ts` adds them to each surface's shader. `roomLights.ts` finds the plan's room lights, and `roomMap.ts` finds its openings and maps which room and which opening is where, for the shaders to look up. The parts are added to three.js's own material shader by replacing pieces of it, which fails, in the tests too, if an update to three.js no longer has them (`shaderPatch.ts`).

## Decisions

- **Points only 10mm under a floor count as on it** (`FLOOR_MARGIN_METRES` in `roomMap.ts`, 2026-12-18), less than the thinnest decking, so a floor's surfaces are in its room, but the joists under it are lit as in the space below. With 50mm, the top 30mm of each joist's side was lit as the room above, a light band along every joist.
- **Light carries on through doorways.** Giving each room one value for bounce light made a hard line across the floor where rooms meet. Fading between the two values near the doorway still looked wrong, as light reaches both sides of the line alike. Spreading it as a field has no line to hide. A closed room keeps exactly its own estimate, and rooms joined by an opening share light, falling off over about 1.5m (`SPREAD_METRES`, chosen by eye).
- **Points in another room count only if the way to them goes through an opening** (`roomWay` in `surfaceLight.ts`), for both sky and bounce. Openings down to the floor and virtual walls are ways through. An earlier version faded this out near an opening's sides, which left a line at each jamb. Points under the floor never count, as they made a dark line across doorways.
- **The sky's points are smoothed once they are all in:** each is averaged twice with those around it that it has a way to. A point far from a window sees few of the directions, so neighbours differed enough to look blotchy. Points that see nothing at all are inside walls, and are left out.
- **512 directions, not 2048.** With smoothing, the user couldn't tell the difference, and the work is a quarter. 2048 took about 16 seconds on the user's phone.
- **No bounce grid.** Working out bounce light point by point, like the sky's, was tried and dropped: moving around was sluggish while it was worked out, shadows weren't notably better, and the lines at doorways remained. It is kept on the `grid-bounce` branch.
- **The exposure follows the view, not the room** (2026-12-13). It was worked out from the estimated light of the room the camera was in, so it changed on crossing a doorway, and made the dining room 1.4 stops brighter than the lounge although they measure about the same. Walking between rooms or through an outside door should feel like real life:
  - It doesn't change while the view is within 2 stops of what it suits, so most rooms don't change it and a darker room looks darker.
  - Past that it eases to the view, starting and ending gently, over about a second. The user chose that over five seconds after trying both (2026-12-14).
  - It makes up only 85% of a difference, so bright places still look brighter once adapted.
  - It starts out right for the view when the 3D view opens or the camera is put somewhere else. It is set so that the lounge by day looks as the user liked it.
- **The house is brightened all alike,** part of the way to how it would look from inside when seen from outside. The user preferred it always on to only when the camera is outside, or not at all (2026-12-14), so it isn't a choice. Brightening each room by its own amount also made lines between rooms. How much depends on the light outdoors and in the rooms, not on the exposure, which would otherwise partly undo itself indoors when set by hand. It is the same wherever the camera looks.
- **Ceilings cast shadows as if 50mm thicker upwards.** The sun's shadow pixels are about 13mm across on the user's plan, more than a 10mm ceiling lining, so without a roof, sunlight showed along the tops of the walls. For the same reason the tolerance that keeps surfaces from shading themselves is a fixed 2mm towards the light; surfaces instead look for shadows slightly in front of themselves.
- **Room lights' shadows don't slow drawing much, as most lights are wholly hidden from a surface,** which is found with five lookups, and the rest of the work is then skipped. Lights reach to where they would give 2.5 lux.
- **Selection highlights and the ground's grid are added after the exposure,** to the colours drawn rather than to the light (`highlight.ts`, `lighting.ts`). As light, a highlight was far too faint to see by day. The grid is part of the ground's shader, as lines just above the ground flickered, and is a little brighter than the ground so that it doesn't glare at night. Simple lighting keeps its own grid.
- **Simple lighting uses three.js's own shaders.** With the lighting's shader always in place, the view took about twice as long to draw even when it was off (performance.md). Rooms aren't mapped until realistic lighting is turned on, either.
- **Rooms are mapped on every floor height they overlap.** There is a map for each height that any building has a floor at, and a point is looked up in the highest one below it. One building's upper floor can be lower than another's ceiling, which left the top of the other's walls dark when rooms were only on their own floor's map. A room with a lower floor than its level's, such as a garage, has its floor at its own height, so it has a map of its own and the face of the step down into it is lit as part of it; its ceiling is still measured from the level's floor. An opening is on the floor its wall stands on, so a garage door is on the garage's floor. Bounce light passes through an opening between rooms that both reach up to its floor, so it is shared through a door from a garage up into the house, and a room is shown the same light on each floor height it reaches; when it was only on its own floor's map, each half of the door's lining was lit as the room on its side, with a hard line between them.
- **The sky isn't a few lights with shadows.** An earlier version used seven, kept for a while to compare with working it out once. They took up most of the textures a shader can have, which left none for the room lights' shadows.
- **Bounce strength starts at 30%** of the estimate, which assumes that nothing in the rooms absorbs light.
- **Names are for readers who aren't experts in 3D graphics** (2026-12-15). Files say what they hold rather than using graphics terms such as baking, and lights in rooms are room lights, as in the panel; code may call one a lamp for short. "Bounce" is kept, as photographers use it, and "reflected" would be confused with the glass's reflections. The panel's "Realistic lighting", once "Sun and shadows", is the `realistic` mode, as it is also used at night.

## Known limits

- Bounce light is the same at every height in a room, and has no shadows. The wall above a door doesn't hold back its spread.
- Bounce light passes a closed door as if it were open. Sky light doesn't, as the door is in the depth pictures.
- The exposure also adapts when parts of the light are turned off to compare them, if that changes the view's brightness by more than 2 stops.
- Room lights don't glint in glass. Their shadows are equally soft however far away what casts them is.
- The sky is worked out again from the start after each change to the plan, whatever the change, and on coming back from the 2D plan.
- The date and time are in the time zone of the device, not of the house.
- Only the first 8 different floor heights, over all the buildings, and 255 rooms are lit as rooms.
- Smoothing softens shading near windows and corners a little, and runs in one go, which may make a brief hitch.
- A faint pale patch can show low on an open door, near its hinges.
