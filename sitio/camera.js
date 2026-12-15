// Camera flight: a pose is [aim x, y, z, log distance, azimuth, polar angle, frame x, frame y, frame zoom].
// Moving those values instead of the raw position makes the camera travel around the subject, never through it.
const RATE = 3.8, LEAD = 7, TURN = 2 * Math.PI;

export function poseOf(position, aim, frame) {
  const x = position.x - aim.x, y = position.y - aim.y, z = position.z - aim.z, r = Math.hypot(x, y, z);
  return [aim.x, aim.y, aim.z, Math.log(r), Math.atan2(x, z), Math.acos(y / r), frame.x, frame.y, frame.zoom];
}

export function applyPose(pose, position, aim, frame) {
  const r = Math.exp(pose[3]), flat = r * Math.sin(pose[5]);
  aim.set(pose[0], pose[1], pose[2]);
  position.set(aim.x + flat * Math.sin(pose[4]), aim.y + r * Math.cos(pose[5]), aim.z + flat * Math.cos(pose[4]));
  [frame.x, frame.y, frame.zoom] = pose.slice(6);
}

// Passing the current flight redirects it and keeps its speed, so scrolling on never stops the camera dead.
export function flyTo(goal, from, flight) {
  flight ??= { at: [...from], lead: [...from], speed: from.map(() => 0) };
  flight.goal = [...goal];
  // Turn the short way around.
  flight.goal[4] += TURN * Math.round((flight.at[4] - goal[4]) / TURN);
  return flight;
}

// Lowest height for a camera `gap` metres from the walls of a building `top` metres high: over the roof at 0, free again at `reach`.
export function heightOver(top, gap, reach) {
  const away = Math.min(1, gap / reach);
  return top * (1 - away * away * (3 - 2 * away));
}

// Exact critically damped step, stable at any frame rate. Returns false once the camera has settled.
export function stepFlight({ at, lead, speed, goal }, dt) {
  const away = Math.hypot(goal[0] - at[0], goal[1] - at[1], goal[2] - at[2]) / Math.exp(goal[3]);
  const rise = Math.min(0.4, 0.3 * away); // step back while crossing between distant subjects
  const follow = 1 - Math.exp(-LEAD * dt), decay = Math.exp(-RATE * dt);
  let moving = false;
  for (let i = 0; i < at.length; i++) {
    lead[i] += (goal[i] + (i === 3 ? rise : 0) - lead[i]) * follow;
    const gap = at[i] - lead[i], push = (speed[i] + RATE * gap) * dt;
    at[i] = lead[i] + (gap + push) * decay;
    speed[i] = (speed[i] - RATE * push) * decay;
    const unit = i < 3 ? Math.exp(goal[3]) : 1;
    moving ||= Math.abs(goal[i] - at[i]) > 0.001 * unit || Math.abs(speed[i]) > 0.004 * unit;
  }
  return moving;
}
