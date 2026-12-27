# The Long Interior

An original VR liminal-horror game. Behind an ordinary service door is a building
with no outside. The **Lantern Bureau** sends people in to map it. Things live there.

All places, creatures and names here are original. Do not paste in text, images or
characters from other games or wikis.

## Modes
| Mode | You are | Goal |
|---|---|---|
| Expedition | A Bureau surveyor | Recover the echoes in a stratum, unlock the lift, go deeper. No last floor. |
| Warden | A Bureau soldier | Find and contain every anomaly on the site. Each win raises your rank. |
| Anomaly | The thing in the dark | Remove every guard before their lamps burn you away. |

## Why it stays interesting
- Strata are generated from a seed and depth, so there is always another one.
- Each stratum type has its own **pulse**, a timed event that changes the rules.
- Depth adds size, more anomalies and, from depth 6, mutators that combine.
- Each anomaly has a behaviour and a different containment rule. Studying it reveals the rule.
- Research buys upgrades with rising cost. Death costs one depth, never your logbook.

## Strata
| Stratum | Pulse |
|---|---|
| The Night Laundry | Steam: you can barely see |
| Orchard Garage | Blackout: ceiling lights die |
| The Tidal Library | Flood: everyone wades, you slowly |
| Hothouse Court | Spores: stamina drains |
| The Quiet Exchange | Ringing: every phone gives away your position |

## Anomalies
| Name | Hunts by | Snare holds only when |
|---|---|---|
| Tallow Usher | Your lamp | Your lamp is off |
| Murmur | Your noise | You are standing still |
| The Lodger | Walking your exact trail | It is within 4 metres |
| The Understudy | Posing as an echo | Your lamp is on |

## Next steps
1. Headset playtest: comfort, speed, reach, frame rate.
2. AI squadmates in Warden, then online multiplayer (guards against a player anomaly).
3. More strata and anomalies: add an entry in `src/core.js`, a look in `src/main.js`.
4. Story: recorded Bureau logs, landmark rooms, boss containments every ten depths.
5. Recorded sound and modelled art to replace the generated placeholders.
