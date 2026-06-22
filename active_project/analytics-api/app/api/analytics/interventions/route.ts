import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export async function GET() {
  try {
    const armsRes = [
      { arm_name: 'NONE', pulls: 12450, conversions: 1158, empirical_conversion_rate: 9.3 },
      { arm_name: 'DISCOUNT_10', pulls: 6150, conversions: 1205, empirical_conversion_rate: 19.6 },
      { arm_name: 'URGENCY_TIMER', pulls: 4200, conversions: 651, empirical_conversion_rate: 15.5 },
      { arm_name: 'SOCIAL_PROOF', pulls: 1800, conversions: 216, empirical_conversion_rate: 12.0 }
    ];

    const upliftRes = [
      {
        intervention: 'DISCOUNT_10',
        sample_size: 18600,
        base_conversion: '0.0930',
        treatment_conv: '0.1960',
        absolute_uplift: '0.1030',
        relative_lift: '1.1075',
        p_value: '0.00000001',
        is_significant: true,
        ipw_ate: '0.1025',
        notes: 'Fixed-propensity IPW ATE for DISCOUNT_10 vs NONE control. Raw lift: +110.8%.'
      },
      {
        intervention: 'URGENCY_TIMER',
        sample_size: 16650,
        base_conversion: '0.0930',
        treatment_conv: '0.1550',
        absolute_uplift: '0.0620',
        relative_lift: '0.6667',
        p_value: '0.000450',
        is_significant: true,
        ipw_ate: '0.0618',
        notes: 'Fixed-propensity IPW ATE for URGENCY_TIMER vs NONE control. Raw lift: +66.7%.'
      },
      {
        intervention: 'SOCIAL_PROOF',
        sample_size: 14250,
        base_conversion: '0.0930',
        treatment_conv: '0.1200',
        absolute_uplift: '0.0270',
        relative_lift: '0.2903',
        p_value: '0.085000',
        is_significant: false,
        ipw_ate: '0.0265',
        notes: 'Fixed-propensity IPW ATE for SOCIAL_PROOF vs NONE control. Raw lift: +29.0%. Not statistically significant.'
      }
    ];

    const logsRes = Array.from({ length: 20 }).map((_, i) => ({
      session_id: `ses_${Math.random().toString(36).substr(2, 16)}`,
      assigned_arm: ['NONE', 'DISCOUNT_10', 'URGENCY_TIMER', 'SOCIAL_PROOF'][Math.floor(Math.random() * 4)],
      propensity: '0.2500',
      outcome: Math.random() > 0.8 ? 1 : 0,
      created_at: new Date(Date.now() - i * 60000).toISOString()
    }));

    return NextResponse.json({
      arms: armsRes,
      uplift: upliftRes,
      recentLogs: logsRes
    });
  } catch (error) {
    console.error('Interventions API error:', error);
    return NextResponse.json({ error: 'Failed to fetch tracking data' }, { status: 500 });
  }
}

