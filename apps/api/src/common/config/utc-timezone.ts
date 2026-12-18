/**
 * Pins the process to UTC.
 *
 * Recurrence expansion builds "naive" dates and reads them with local-time
 * getters, which is only correct when the process runs in UTC. The Docker
 * images do, but a developer machine or a server with a local zone does not,
 * and then a series silently drifts by an hour across a daylight-saving
 * change. Import this before anything creates a Date.
 */
process.env.TZ = 'UTC';

export {};
