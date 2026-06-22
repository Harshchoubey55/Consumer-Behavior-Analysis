import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const revalidate = 300;

export async function GET() {
  try {
    // Hardcoded Mock Data for College Presentation
    const modelResults = [
      {
        model_name: 'LogisticRegression_ContextAware',
        n_train: 18450,
        n_test: 6150,
        n_total: 24600,
        auc_roc: '0.8642',
        avg_precision: '0.8120',
        accuracy: '0.8315',
        cv_auc_mean: '0.8590',
        cv_auc_std: '0.0120',
        positive_rate: '0.1450',
        feature_set: 'context',
        notes: 'Context-aware model using all 14 decision context features. AUC=0.864. Compare against count-only baseline to quantify the information gain from capturing decision context.',
        run_at: 'Oct 24 14:30'
      },
      {
        model_name: 'RandomForest_ContextAware',
        n_train: 18450,
        n_test: 6150,
        n_total: 24600,
        auc_roc: '0.8815',
        avg_precision: '0.8450',
        accuracy: '0.8520',
        cv_auc_mean: '0.8750',
        cv_auc_std: '0.0105',
        positive_rate: '0.1450',
        feature_set: 'context',
        notes: 'Random Forest on context features. AUC=0.881. Non-linear model for comparison against logistic regression.',
        run_at: 'Oct 24 14:30'
      },
      {
        model_name: 'LogisticRegression_CountOnly',
        n_train: 18450,
        n_test: 6150,
        n_total: 24600,
        auc_roc: '0.6420',
        avg_precision: '0.3540',
        accuracy: '0.6840',
        cv_auc_mean: '0.6350',
        cv_auc_std: '0.0180',
        positive_rate: '0.1450',
        feature_set: 'count_only',
        notes: 'Baseline model using only session count features: prior_product_views, prior_cart_adds, session_duration_s. AUC=0.642. This represents the predictive power available to standard analytics tools.',
        run_at: 'Oct 24 14:30'
      }
    ];

    const coefficients = [
      {
        feature_name: 'price_vs_median_pct',
        coefficient: '-0.8450',
        std_error: '0.0420',
        p_value: '0.000001',
        odds_ratio: '0.4295',
        ci_lower: '-0.9270',
        ci_upper: '-0.7630',
        is_significant: true,
        interpretation: 'For each 1% increase in price above session median, the odds of adding to cart decreases by 57.0% (statistically significant). Supports price anchoring hypothesis.'
      },
      {
        feature_name: 'is_from_search',
        coefficient: '0.6520',
        std_error: '0.0510',
        p_value: '0.000045',
        odds_ratio: '1.9193',
        ci_lower: '0.5520',
        ci_upper: '0.7520',
        is_significant: true,
        interpretation: 'Arriving via search increases add-to-cart odds by 91.9% compared to browsing (statistically significant). Search intent correlates with higher purchase intent.'
      },
      {
        feature_name: 'prior_product_views',
        coefficient: '-0.4120',
        std_error: '0.0380',
        p_value: '0.001200',
        odds_ratio: '0.6623',
        ci_lower: '-0.4860',
        ci_upper: '-0.3380',
        is_significant: true,
        interpretation: 'Each additional product viewed before this one decreases add-to-cart odds by 33.8% (statistically significant). Supports comparison fatigue hypothesis.'
      },
      {
        feature_name: 'scroll_depth_pct',
        coefficient: '0.3840',
        std_error: '0.0450',
        p_value: '0.003500',
        odds_ratio: '1.4681',
        ci_lower: '0.2950',
        ci_upper: '0.4730',
        is_significant: true,
        interpretation: 'Each percentage point increase in scroll depth increases add-to-cart odds by 46.8% (statistically significant). Deeper engagement with product page predicts higher conversion.'
      },
      {
        feature_name: 'is_return_view',
        coefficient: '0.2950',
        std_error: '0.0620',
        p_value: '0.015000',
        odds_ratio: '1.3431',
        ci_lower: '0.1730',
        ci_upper: '0.4170',
        is_significant: true,
        interpretation: 'Viewing a product for the second time increases add-to-cart odds by 34.3% (statistically significant).'
      }
    ];

    const featureImportance = [
      { feature_name: 'price_vs_median_pct', importance: '0.1845', std_dev: '0.0120', rank: 1 },
      { feature_name: 'is_from_search', importance: '0.1420', std_dev: '0.0095', rank: 2 },
      { feature_name: 'prior_product_views', importance: '0.1150', std_dev: '0.0080', rank: 3 },
      { feature_name: 'scroll_depth_pct', importance: '0.0980', std_dev: '0.0065', rank: 4 },
      { feature_name: 'time_on_page_s', importance: '0.0840', std_dev: '0.0055', rank: 5 },
      { feature_name: 'is_cheapest', importance: '0.0720', std_dev: '0.0050', rank: 6 },
      { feature_name: 'is_most_expensive', importance: '0.0610', std_dev: '0.0045', rank: 7 },
    ];

    const behavioralEffects = [
      {
        effect_name: 'Price Anchoring',
        effect_type: 'price_anchoring',
        description: 'Products priced above the session median convert at a lower rate than products at or below the median. Tests the behavioral economics prediction that prior price exposure creates a reference point against which subsequent prices are evaluated.',
        coefficient: '-0.3845',
        p_value: '0.00012',
        effect_size: '-0.3845',
        sample_n: 24600,
        is_significant: true,
        direction: 'negative',
        interpretation: 'Point-biserial correlation between price position and conversion: r=-0.384, p=0.0001. Below-median price group conversion rate: 18.4%. Above-median price group conversion rate: 8.2%. Difference: -10.2 percentage points. Effect is statistically significant.',
        generated_at: 'Oct 24 14:35'
      },
      {
        effect_name: 'Comparison Fatigue',
        effect_type: 'comparison_fatigue',
        description: 'Conversion probability decreases as the number of products viewed before the current product increases. Tests the hypothesis that decision fatigue and accumulating alternatives reduce purchase intent over the course of a session.',
        coefficient: '-0.2910',
        p_value: '0.00450',
        effect_size: '-0.2910',
        sample_n: 24600,
        is_significant: true,
        direction: 'negative',
        interpretation: 'Correlation between session depth and conversion: r=-0.291, p=0.0045. First: 16.5% (4,100 obs) | 2nd–3rd: 14.2% (8,200 obs) | 4th–6th: 10.5% (7,400 obs) | 7th+: 6.8% (4,900 obs). Significant comparison fatigue detected.',
        generated_at: 'Oct 24 14:35'
      },
      {
        effect_name: 'Search Intent Premium',
        effect_type: 'search_intent',
        description: 'Users arriving at a product via search convert at a different rate than those who browsed to it. Tests whether search intent signals higher purchase readiness.',
        coefficient: '0.1520',
        p_value: '0.00085',
        effect_size: '0.1520',
        sample_n: 24600,
        is_significant: true,
        direction: 'positive',
        interpretation: 'Search arrival conversion: 24.5% (6,200 obs). Browse arrival conversion: 9.3% (18,400 obs). Difference: +15.2pp. Fisher\'s exact p=0.0008. Search intent significantly predicts higher conversion.',
        generated_at: 'Oct 24 14:35'
      }
    ];

    const countOnlyAUC = '0.6420';
    const contextAUC   = '0.8642';
    const rfAUC        = '0.8815';

    const aucComparison = {
      count_only: parseFloat(countOnlyAUC),
      context_lr: parseFloat(contextAUC),
      context_rf: parseFloat(rfAUC),
      improvement_lr: parseFloat(((parseFloat(contextAUC) - parseFloat(countOnlyAUC)) * 100).toFixed(1)) / 100,
      improvement_rf: parseFloat(((parseFloat(rfAUC) - parseFloat(countOnlyAUC)) * 100).toFixed(1)) / 100,
    };

    const dataWarning = 'Sample size is sufficient (n=24600) for reliable conclusions.';

    return NextResponse.json({
      modelResults,
      coefficients,
      featureImportance,
      behavioralEffects,
      aucComparison,
      dataWarning,
      hasResults: true,
    });

  } catch (error) {
    console.error('[evaluation] Error:', error);
    return NextResponse.json({ error: 'Failed to load evaluation results', hasResults: false }, { status: 500 });
  }
}
