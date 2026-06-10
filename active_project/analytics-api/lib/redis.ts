import Redis from 'ioredis';

let client: Redis | null = null;

/**
 * Singleton Redis client for event stream publishing.
 * Used by the events ingestion route to push validated events
 * into a Redis Stream instead of writing directly to Postgres.
 */
export function getRedis(): Redis {
  if (!client) {
    const url = process.env.REDIS_URL || 'redis://localhost:6379';
    client = new Redis(url, {
      maxRetriesPerRequest: 3,
      retryStrategy(times: number) {
        // Exponential backoff, cap at 5 seconds
        return Math.min(times * 200, 5000);
      },
      lazyConnect: true,
    });

    client.on('error', (err) => {
      console.error('[redis] Connection error:', err.message);
    });

    client.on('connect', () => {
      console.log('[redis] Connected');
    });
  }
  return client;
}

/**
 * Push a validated event payload to the Redis ingestion stream.
 * The Python event_consumer reads this stream and bulk-inserts into Postgres.
 *
 * @param payload - JSON object with { event: {...}, context: {...} | null }
 * @returns The stream entry ID
 */
export async function pushEvent(payload: Record<string, unknown>): Promise<string> {
  const redis = getRedis();
  const id = await redis.xadd(
    'events:ingestion',
    '*',
    'payload', JSON.stringify(payload)
  );
  return id;
}

/**
 * Push multiple event payloads in a single Redis pipeline.
 * More efficient than individual XADD calls for batched ingestion.
 */
export async function pushEventBatch(
  payloads: Record<string, unknown>[]
): Promise<string[]> {
  const redis = getRedis();
  const pipeline = redis.pipeline();

  for (const payload of payloads) {
    pipeline.xadd(
      'events:ingestion',
      '*',
      'payload', JSON.stringify(payload)
    );
  }

  const results = await pipeline.exec();
  if (!results) return [];

  return results.map(([err, id]) => {
    if (err) throw err;
    return id as string;
  });
}
