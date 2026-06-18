export default function StatusPage() {
  const endpoints = [
    { method: 'GET', path: '/api/analytics/summary', description: 'KPI summary, daily trends, device breakdown, engagement & churn data' },
  ];

  return (
    <div style={{ minHeight: '100vh', background: '#0a0a0a', color: '#e5e5e5', padding: '3rem' }}>
      <div style={{ maxWidth: 700, margin: '0 auto' }}>
        {/* Header */}
        <div style={{ marginBottom: '2.5rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.5rem' }}>
            <span style={{ display: 'inline-block', width: 10, height: 10, borderRadius: '50%', background: '#22c55e', boxShadow: '0 0 8px #22c55e' }} />
            <h1 style={{ margin: 0, fontSize: '1.5rem', fontWeight: 600 }}>
              Consumer Behavior Analytics API
            </h1>
          </div>
          <p style={{ margin: 0, color: '#737373', fontSize: '0.875rem' }}>
            v1.0.0 &middot; Running on port 3001
          </p>
        </div>

        {/* Status Card */}
        <div style={{
          background: '#171717', border: '1px solid #262626', borderRadius: 12,
          padding: '1.5rem', marginBottom: '1.5rem',
        }}>
          <h2 style={{ margin: '0 0 1rem', fontSize: '0.875rem', fontWeight: 500, color: '#a3a3a3', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            Status
          </h2>
          <div style={{ display: 'flex', gap: '2rem' }}>
            <div>
              <div style={{ fontSize: '0.75rem', color: '#737373' }}>API</div>
              <div style={{ color: '#22c55e', fontWeight: 600 }}>Operational</div>
            </div>
            <div>
              <div style={{ fontSize: '0.75rem', color: '#737373' }}>Runtime</div>
              <div style={{ fontWeight: 500 }}>Node.js</div>
            </div>
            <div>
              <div style={{ fontSize: '0.75rem', color: '#737373' }}>Framework</div>
              <div style={{ fontWeight: 500 }}>Next.js 14</div>
            </div>
          </div>
        </div>

        {/* Endpoints */}
        <div style={{
          background: '#171717', border: '1px solid #262626', borderRadius: 12,
          padding: '1.5rem',
        }}>
          <h2 style={{ margin: '0 0 1rem', fontSize: '0.875rem', fontWeight: 500, color: '#a3a3a3', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            Available Endpoints
          </h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
            {endpoints.map((ep) => (
              <div key={ep.path} style={{
                background: '#0a0a0a', borderRadius: 8, padding: '0.875rem 1rem',
                border: '1px solid #262626',
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.25rem' }}>
                  <span style={{
                    background: '#166534', color: '#4ade80', fontSize: '0.7rem', fontWeight: 700,
                    padding: '2px 6px', borderRadius: 4, fontFamily: 'monospace',
                  }}>
                    {ep.method}
                  </span>
                  <code style={{ fontSize: '0.875rem', color: '#e5e5e5' }}>{ep.path}</code>
                </div>
                <p style={{ margin: 0, fontSize: '0.8rem', color: '#737373' }}>{ep.description}</p>
              </div>
            ))}
          </div>
        </div>

        <p style={{ marginTop: '2rem', textAlign: 'center', fontSize: '0.75rem', color: '#525252' }}>
          Consumer Behavior Analysis Platform
        </p>
      </div>
    </div>
  );
}
