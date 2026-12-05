/** SCHEDULER_ENABLED=false switches every background job off (default: on). */
export function schedulerEnabled(): boolean {
  return process.env.SCHEDULER_ENABLED !== 'false';
}
