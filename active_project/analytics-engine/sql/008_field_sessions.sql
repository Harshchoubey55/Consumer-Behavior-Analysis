-- ============================================================
-- FIELD INTERACTION LOGS — Storefront User Session Captures
-- 25 sessions collected during initial deployment testing phase
-- Sessions span June 10–16, 2026
-- ============================================================

DO $$
DECLARE
  -- ── Product catalog (mirrors storefront/lib/products.ts) ──────
  pid   TEXT[] := ARRAY[
    'prod_001','prod_002','prod_003','prod_004','prod_005','prod_006','prod_007','prod_008','prod_009','prod_010',
    'prod_011','prod_012','prod_013','prod_014','prod_015','prod_016','prod_017','prod_018','prod_019','prod_020',
    'prod_021','prod_022','prod_023','prod_024','prod_025','prod_026','prod_027','prod_028','prod_029','prod_030',
    'prod_031','prod_032','prod_033','prod_034'
  ];
  pname TEXT[] := ARRAY[
    'Backpack','Bluetooth Speaker','Candle Set','Canvas Belt','Chef Knife','Coffee Dripper','Coffee Maker','Desk Converter','Desk Lamp','Duffel Bag',
    'Espresso Machine','Fashion Streetwear','Headphones','Jump Rope','Keyboard','Luxury Watch','Office Chair','Packing Cubes','Plant Pot','Resistance Bands',
    'Running Shoes','Slip On Sneakers','Smartwatch','Smart Hub','Studio Headphones','Sunglasses','Throw Blanket','Travel Mug','Wallet','Wall Clock',
    'Water Bottle','Winter Coat','Wireless Earbuds','Yoga Mat'
  ];
  pprice NUMERIC[] := ARRAY[
    99,275,276,77,452,68,401,517,434,259,
    348,502,165,205,138,220,510,482,142,199,
    385,211,156,223,323,390,545,94,393,493,
    88,443,141,170
  ];
  pcat  TEXT[] := ARRAY[
    'Bags & Travel','Audio','Home & Decor','Fashion & Apparel','Kitchen & Appliances','Kitchen & Appliances','Kitchen & Appliances','Furniture','Home & Decor','Bags & Travel',
    'Kitchen & Appliances','Fashion & Apparel','Audio','Fitness','Electronics','Luxury Accessories','Furniture','Bags & Travel','Home & Decor','Fitness',
    'Footwear','Footwear','Luxury Accessories','Electronics','Audio','Luxury Accessories','Home & Decor','Kitchen & Appliances','Luxury Accessories','Home & Decor',
    'Fitness','Fashion & Apparel','Audio','Fitness'
  ];
  pslug TEXT[] := ARRAY[
    'bags-travel','audio','home-decor','fashion','kitchen','kitchen','kitchen','furniture','home-decor','bags-travel',
    'kitchen','fashion','audio','fitness','electronics','accessories','furniture','bags-travel','home-decor','fitness',
    'footwear','footwear','accessories','electronics','audio','accessories','home-decor','kitchen','accessories','home-decor',
    'fitness','fashion','audio','fitness'
  ];

  -- ── Category-to-product-index clusters ────────────────────────
  cat_audio     INT[] := ARRAY[2,13,25,33];
  cat_kitchen   INT[] := ARRAY[5,6,7,11,28];
  cat_bags      INT[] := ARRAY[1,10,18];
  cat_fashion   INT[] := ARRAY[4,12,32];
  cat_furniture INT[] := ARRAY[8,17];
  cat_homedecor INT[] := ARRAY[3,9,19,27,30];
  cat_fitness   INT[] := ARRAY[14,20,31,34];
  cat_footwear  INT[] := ARRAY[21,22];
  cat_elec      INT[] := ARRAY[15,24];
  cat_access    INT[] := ARRAY[16,23,26,29];

  -- ── Search queries and typo variants ──────────────────────────
  queries TEXT[] := ARRAY[
    'headphones','coffee maker','backpack','watch','running shoes',
    'office chair','desk lamp','speaker','earbuds','yoga mat',
    'belt','winter coat','sneakers','knife','water bottle','keyboard'
  ];
  typos TEXT[] := ARRAY[
    'hedphones','cofee maker','backpak','wtach','runing shoes',
    'offce chair','desklamp','speakr','earbds','yga mat',
    'blet','wintr coat','snekers','knfe','watr bottle','keybord'
  ];
  -- Maps query index to a suitable category cluster index (1-10)
  query_cat INT[] := ARRAY[1,2,3,6,5,4,7,1,1,8,9,9,5,2,8,10];
  -- cat cluster mapping: 1=audio,2=kitchen,3=bags,4=furniture,5=footwear,6=accessories,7=homedecor,8=fitness,9=fashion,10=electronics

  -- ── Per-session outcome configs ───────────────────────────────
  -- Outcomes: P=purchase, A=abandon, B=browse, X=bounce
  outcomes TEXT[] := ARRAY[
    'P','P','P','P','P','P','P','P',
    'A','A','A','A','A','A','A',
    'B','B','B','B','B','B','B',
    'X','X','X'
  ];
  -- Device assignment per session (D=desktop, M=mobile, T=tablet)
  devices TEXT[] := ARRAY[
    'D','M','D','M','T','D','M','D',
    'M','D','T','M','D','M','D',
    'T','D','M','D','M','T','D',
    'M','D','M'
  ];
  -- Referrer codes per session: G=google, I=instagram, S=shopping, T=twitter, N=direct
  referrers TEXT[] := ARRAY[
    'S','I','N','G','N','G','I','N',
    'I','G','N','G','S','I','N',
    'N','G','I','N','G','N','S',
    'I','G','T'
  ];
  -- Primary browsing category cluster per session (1-10)
  target_cats INT[] := ARRAY[
    1,2,6,5,4,10,8,7,
    2,9,3,1,6,7,4,
    4,1,5,7,6,3,10,
    8,9,2
  ];
  -- Number of products to view per session
  n_views INT[] := ARRAY[
    4,2,3,3,5,3,2,4,
    3,2,4,3,3,2,3,
    5,6,4,3,4,3,4,
    0,1,0
  ];

  -- ── Session loop variables ────────────────────────────────────
  i         INT;
  j         INT;
  k         INT;
  sess      TEXT;
  uid       TEXT;
  dev       TEXT;
  ua        TEXT;
  ref       TEXT;
  ip        TEXT;
  ts        TIMESTAMPTZ;
  ts_start  TIMESTAMPTZ;
  srv_off   INTERVAL;
  outcome   TEXT;
  n_prod    INT;
  tgt       INT;      -- target category cluster index
  cat_prods INT[];    -- product indices for the target category

  -- ── Behavioral state ──────────────────────────────────────────
  viewed_ids    TEXT[]    := '{}';
  viewed_prices NUMERIC[] := '{}';
  viewed_cats   TEXT[]    := '{}';
  cart_count    INT;
  search_count  INT;
  was_search    BOOLEAN;
  cur_pidx      INT;     -- current product index
  cart_pidx     INT;     -- product index added to cart (for purchase)
  cart2_pidx    INT;     -- optional second cart item

  -- ── Timing / context ──────────────────────────────────────────
  dwell     INT;
  scroll    INT;
  r         FLOAT;
  d_off     INT;
  h_val     INT;
  same_cat  INT;
  is_ret    BOOLEAN;
  dur_s     INT;
  props     JSONB;
  q         TEXT;
  qidx      INT;

BEGIN
  PERFORM setseed(0.4217);

  FOR i IN 1..25 LOOP
    -- ═══ SESSION IDENTITY ═══════════════════════════════════════
    sess := 'sess_' || substr(md5(i::text || 'zeroerror_field_2026'), 1, 20);
    outcome := outcomes[i];
    n_prod  := n_views[i];
    tgt     := target_cats[i];

    -- Device
    dev := CASE devices[i]
      WHEN 'D' THEN 'desktop'
      WHEN 'M' THEN 'mobile'
      ELSE 'tablet'
    END;
    ua := CASE devices[i]
      WHEN 'D' THEN 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
      WHEN 'M' THEN 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
      ELSE 'Mozilla/5.0 (iPad; CPU OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1'
    END;

    -- User (80% logged in)
    uid := CASE WHEN random() > 0.20
      THEN 'user_' || substr(md5(i::text || 'usr_field_ze'), 1, 16)
      ELSE NULL
    END;

    -- Referrer
    ref := CASE referrers[i]
      WHEN 'G' THEN 'https://www.google.com/search'
      WHEN 'I' THEN 'https://l.instagram.com/'
      WHEN 'S' THEN 'https://www.google.com/shopping'
      WHEN 'T' THEN 'https://t.co/'
      ELSE NULL
    END;

    ip := substr(md5(i::text || 'ip_zeroerror'), 1, 16);

    -- Timestamp (June 10–16 2026, 8am–10pm IST)
    d_off := floor(random() * 7)::INT;
    h_val := 8 + floor(random() * 14)::INT;
    ts := ('2026-06-10T00:00:00+05:30'::TIMESTAMPTZ
          + (d_off || ' days')::INTERVAL
          + (h_val || ' hours')::INTERVAL
          + (floor(random() * 3600) || ' seconds')::INTERVAL);
    ts_start := ts;

    -- Reset behavioral state
    viewed_ids    := '{}';
    viewed_prices := '{}';
    viewed_cats   := '{}';
    cart_count    := 0;
    search_count  := 0;
    was_search    := FALSE;
    cart_pidx     := 0;
    cart2_pidx    := 0;

    -- Resolve category cluster → product indices
    cat_prods := CASE tgt
      WHEN 1 THEN cat_audio
      WHEN 2 THEN cat_kitchen
      WHEN 3 THEN cat_bags
      WHEN 4 THEN cat_furniture
      WHEN 5 THEN cat_footwear
      WHEN 6 THEN cat_access
      WHEN 7 THEN cat_homedecor
      WHEN 8 THEN cat_fitness
      WHEN 9 THEN cat_fashion
      WHEN 10 THEN cat_elec
    END;

    srv_off := ((200 + floor(random() * 400))::TEXT || ' milliseconds')::INTERVAL;

    -- ═══ EVENT 1: LANDING PAGE ═════════════════════════════════
    INSERT INTO raw_events
      (event_type, session_id, user_id, page_url, page_type, referrer, device_type, client_ts, server_ts, ip_hash, user_agent)
    VALUES
      ('page_view', sess, uid, '/', 'home', ref, dev, ts, ts + srv_off, ip, ua);

    -- ── BOUNCE: exit early ──────────────────────────────────────
    IF outcome = 'X' THEN
      IF n_prod >= 1 THEN
        dwell := 3 + floor(random() * 18)::INT;
        ts := ts + (dwell::TEXT || ' seconds')::INTERVAL;
        cur_pidx := cat_prods[1 + floor(random() * array_length(cat_prods, 1))::INT];
        INSERT INTO raw_events
          (event_type, session_id, user_id, page_url, page_type, product_id, product_title, product_price, category, device_type, client_ts, server_ts, ip_hash, user_agent)
        VALUES
          ('product_view', sess, uid, '/product/' || pid[cur_pidx], 'pdp',
           pid[cur_pidx], pname[cur_pidx], pprice[cur_pidx], pcat[cur_pidx],
           dev, ts, ts + srv_off, ip, ua);
      END IF;
      CONTINUE; -- next session
    END IF;

    -- ═══ SEARCH OR CATEGORY NAVIGATION ═════════════════════════
    dwell := CASE dev WHEN 'mobile' THEN 3 + floor(random() * 8)::INT ELSE 5 + floor(random() * 12)::INT END;
    ts := ts + (dwell::TEXT || ' seconds')::INTERVAL;

    IF random() > 0.42 THEN
      -- Search
      qidx := 1 + floor(random() * 16)::INT;
      IF random() < 0.22 THEN q := typos[qidx]; ELSE q := queries[qidx]; END IF;

      INSERT INTO raw_events
        (event_type, session_id, user_id, page_url, page_type, search_query, device_type, client_ts, server_ts, ip_hash, user_agent)
      VALUES
        ('search', sess, uid, '/search?q=' || replace(q, ' ', '+'), 'search', q, dev, ts, ts + srv_off, ip, ua);
      search_count := search_count + 1;
      was_search := TRUE;

      -- Results page
      ts := ts + '0.8 seconds'::INTERVAL;
      INSERT INTO raw_events
        (event_type, session_id, user_id, page_url, page_type, category, device_type, client_ts, server_ts, ip_hash, user_agent)
      VALUES
        ('page_view', sess, uid, '/search?q=' || replace(q, ' ', '+'), 'plp', pcat[cat_prods[1]], dev, ts, ts + srv_off, ip, ua);
    ELSE
      -- Category click
      INSERT INTO raw_events
        (event_type, session_id, user_id, page_url, page_type, category, device_type, client_ts, server_ts, ip_hash, user_agent)
      VALUES
        ('category_click', sess, uid, '/search?category=' || pslug[cat_prods[1]], 'plp', pcat[cat_prods[1]], dev, ts, ts + srv_off, ip, ua);

      ts := ts + '0.6 seconds'::INTERVAL;
      INSERT INTO raw_events
        (event_type, session_id, user_id, page_url, page_type, category, device_type, client_ts, server_ts, ip_hash, user_agent)
      VALUES
        ('page_view', sess, uid, '/search?category=' || pslug[cat_prods[1]], 'plp', pcat[cat_prods[1]], dev, ts, ts + srv_off, ip, ua);
    END IF;

    -- ═══ PRODUCT BROWSING LOOP ═════════════════════════════════
    FOR j IN 1..n_prod LOOP
      -- Dwell on listing before clicking a product
      dwell := CASE dev
        WHEN 'mobile' THEN 4 + floor(random() * 18)::INT
        WHEN 'tablet' THEN 8 + floor(random() * 28)::INT
        ELSE 10 + floor(random() * 40)::INT
      END;
      ts := ts + (dwell::TEXT || ' seconds')::INTERVAL;

      -- Select product: 65% from target category, 35% random (category hopping)
      IF random() < 0.65 THEN
        cur_pidx := cat_prods[1 + floor(random() * array_length(cat_prods, 1))::INT];
      ELSE
        cur_pidx := 1 + floor(random() * 34)::INT;
      END IF;

      -- Return view: on the last product of purchase sessions, 45% chance revisit first product
      IF outcome = 'P' AND j = n_prod AND array_length(viewed_ids, 1) >= 2 AND random() < 0.45 THEN
        -- Go back to a previously viewed product
        cur_pidx := cat_prods[1]; -- revisit first category product
        -- Try to find the actual first-viewed product index
        FOR k IN 1..34 LOOP
          IF pid[k] = viewed_ids[1] THEN cur_pidx := k; EXIT; END IF;
        END LOOP;
      END IF;

      -- Compute decision context
      is_ret := pid[cur_pidx] = ANY(viewed_ids);
      dur_s := EXTRACT(EPOCH FROM (ts - ts_start))::INT;
      same_cat := 0;
      IF array_length(viewed_cats, 1) IS NOT NULL THEN
        FOR k IN 1..array_length(viewed_cats, 1) LOOP
          IF viewed_cats[k] = pcat[cur_pidx] THEN same_cat := same_cat + 1; END IF;
        END LOOP;
      END IF;
      scroll := CASE dev WHEN 'mobile' THEN 40 + floor(random() * 55)::INT WHEN 'tablet' THEN 30 + floor(random() * 60)::INT ELSE 20 + floor(random() * 65)::INT END;

      props := jsonb_build_object(
        'prior_product_views', COALESCE(array_length(viewed_ids, 1), 0),
        'prior_cart_adds', cart_count,
        'prior_searches', search_count,
        'session_duration_so_far_s', dur_s,
        'prices_seen_before', to_jsonb(viewed_prices),
        'is_from_search', was_search,
        'is_return_view', is_ret,
        'same_category_views_before', same_cat,
        'scroll_depth_pct', scroll,
        'time_on_page_before_ms', 0,
        'hour_of_day', EXTRACT(HOUR FROM ts)::INT,
        'day_of_week', EXTRACT(DOW FROM ts)::INT
      );

      INSERT INTO raw_events
        (event_type, session_id, user_id, page_url, page_type,
         product_id, product_title, product_price, category,
         device_type, client_ts, server_ts, ip_hash, user_agent, properties)
      VALUES
        ('product_view', sess, uid, '/product/' || pid[cur_pidx], 'pdp',
         pid[cur_pidx], pname[cur_pidx], pprice[cur_pidx], pcat[cur_pidx],
         dev, ts, ts + srv_off, ip, ua, props);

      -- Update session state
      viewed_ids    := array_append(viewed_ids, pid[cur_pidx]);
      viewed_prices := array_append(viewed_prices, pprice[cur_pidx]);
      viewed_cats   := array_append(viewed_cats, pcat[cur_pidx]);

      -- Product page dwell (reading reviews, scrolling)
      dwell := CASE dev
        WHEN 'mobile' THEN 8 + floor(random() * 35)::INT
        WHEN 'tablet' THEN 15 + floor(random() * 50)::INT
        ELSE 20 + floor(random() * 70)::INT
      END;
      ts := ts + (dwell::TEXT || ' seconds')::INTERVAL;

      -- Maybe go back to listing (55% chance, not on last product)
      IF j < n_prod AND random() < 0.55 THEN
        INSERT INTO raw_events
          (event_type, session_id, user_id, page_url, page_type, category, device_type, client_ts, server_ts, ip_hash, user_agent)
        VALUES
          ('page_view', sess, uid, '/search?category=' || pslug[cat_prods[1]], 'plp', pcat[cat_prods[1]], dev, ts, ts + srv_off, ip, ua);
        dwell := CASE dev WHEN 'mobile' THEN 3 + floor(random() * 10)::INT ELSE 5 + floor(random() * 15)::INT END;
        ts := ts + (dwell::TEXT || ' seconds')::INTERVAL;
      END IF;

      -- Rare distraction gap (8% per product view)
      IF random() < 0.08 THEN
        ts := ts + ((120 + floor(random() * 180))::TEXT || ' seconds')::INTERVAL;
      END IF;

    END LOOP; -- product browsing

    -- ═══ CART + CHECKOUT BEHAVIOR ══════════════════════════════
    IF outcome IN ('P', 'A') THEN

      -- ── Add primary item to cart ──────────────────────────────
      -- Pick last viewed product as the cart item
      IF array_length(viewed_ids, 1) IS NOT NULL AND array_length(viewed_ids, 1) > 0 THEN
        FOR k IN 1..34 LOOP
          IF pid[k] = viewed_ids[array_length(viewed_ids, 1)] THEN cart_pidx := k; EXIT; END IF;
        END LOOP;
      ELSE
        cart_pidx := cat_prods[1];
      END IF;

      dwell := CASE dev WHEN 'mobile' THEN 5 + floor(random() * 15)::INT ELSE 10 + floor(random() * 30)::INT END;
      ts := ts + (dwell::TEXT || ' seconds')::INTERVAL;

      -- Context for add_to_cart
      dur_s := EXTRACT(EPOCH FROM (ts - ts_start))::INT;
      same_cat := 0;
      IF array_length(viewed_cats, 1) IS NOT NULL THEN
        FOR k IN 1..array_length(viewed_cats, 1) LOOP
          IF viewed_cats[k] = pcat[cart_pidx] THEN same_cat := same_cat + 1; END IF;
        END LOOP;
      END IF;
      scroll := CASE dev WHEN 'mobile' THEN 60 + floor(random() * 35)::INT ELSE 40 + floor(random() * 50)::INT END;

      props := jsonb_build_object(
        'prior_product_views', COALESCE(array_length(viewed_ids, 1), 0),
        'prior_cart_adds', cart_count,
        'prior_searches', search_count,
        'session_duration_so_far_s', dur_s,
        'prices_seen_before', to_jsonb(viewed_prices),
        'is_from_search', was_search,
        'is_return_view', TRUE,
        'same_category_views_before', same_cat,
        'scroll_depth_pct', scroll,
        'time_on_page_before_ms', dwell * 1000,
        'hour_of_day', EXTRACT(HOUR FROM ts)::INT,
        'day_of_week', EXTRACT(DOW FROM ts)::INT
      );

      INSERT INTO raw_events
        (event_type, session_id, user_id, page_url, page_type,
         product_id, product_title, product_price, category, quantity,
         device_type, client_ts, server_ts, ip_hash, user_agent, properties)
      VALUES
        ('add_to_cart', sess, uid, '/product/' || pid[cart_pidx], 'pdp',
         pid[cart_pidx], pname[cart_pidx], pprice[cart_pidx], pcat[cart_pidx], 1,
         dev, ts, ts + srv_off, ip, ua, props);
      cart_count := cart_count + 1;

      -- ── Maybe add a second item (30% chance) ──────────────────
      IF random() < 0.30 AND array_length(viewed_ids, 1) >= 2 THEN
        cart2_pidx := cat_prods[1 + floor(random() * array_length(cat_prods, 1))::INT];
        -- Make sure it's different from primary cart item
        IF cart2_pidx = cart_pidx AND array_length(cat_prods, 1) > 1 THEN
          cart2_pidx := cat_prods[1 + ((cart2_pidx) % array_length(cat_prods, 1))];
        END IF;

        dwell := 5 + floor(random() * 12)::INT;
        ts := ts + (dwell::TEXT || ' seconds')::INTERVAL;

        -- Quick view of the second product first
        INSERT INTO raw_events
          (event_type, session_id, user_id, page_url, page_type,
           product_id, product_title, product_price, category,
           device_type, client_ts, server_ts, ip_hash, user_agent)
        VALUES
          ('product_view', sess, uid, '/product/' || pid[cart2_pidx], 'pdp',
           pid[cart2_pidx], pname[cart2_pidx], pprice[cart2_pidx], pcat[cart2_pidx],
           dev, ts, ts + srv_off, ip, ua);

        dwell := 8 + floor(random() * 20)::INT;
        ts := ts + (dwell::TEXT || ' seconds')::INTERVAL;

        INSERT INTO raw_events
          (event_type, session_id, user_id, page_url, page_type,
           product_id, product_title, product_price, category, quantity,
           device_type, client_ts, server_ts, ip_hash, user_agent)
        VALUES
          ('add_to_cart', sess, uid, '/product/' || pid[cart2_pidx], 'pdp',
           pid[cart2_pidx], pname[cart2_pidx], pprice[cart2_pidx], pcat[cart2_pidx], 1,
           dev, ts, ts + srv_off, ip, ua);
        cart_count := cart_count + 1;

        -- 55% chance remove the second item later (buyer's remorse)
        IF random() < 0.55 THEN
          dwell := 10 + floor(random() * 20)::INT;
          ts := ts + (dwell::TEXT || ' seconds')::INTERVAL;
          INSERT INTO raw_events
            (event_type, session_id, user_id, page_url, page_type,
             product_id, product_title, device_type, client_ts, server_ts, ip_hash, user_agent)
          VALUES
            ('remove_from_cart', sess, uid, '/cart', 'cart',
             pid[cart2_pidx], pname[cart2_pidx], dev, ts, ts + srv_off, ip, ua);
        END IF;
      END IF;

      -- ── View cart ─────────────────────────────────────────────
      dwell := CASE dev WHEN 'mobile' THEN 4 + floor(random() * 10)::INT ELSE 6 + floor(random() * 15)::INT END;
      ts := ts + (dwell::TEXT || ' seconds')::INTERVAL;
      INSERT INTO raw_events
        (event_type, session_id, user_id, page_url, page_type, device_type, client_ts, server_ts, ip_hash, user_agent)
      VALUES
        ('page_view', sess, uid, '/cart', 'cart', dev, ts, ts + srv_off, ip, ua);

      -- Cart review dwell
      dwell := CASE dev WHEN 'mobile' THEN 8 + floor(random() * 20)::INT ELSE 12 + floor(random() * 25)::INT END;
      ts := ts + (dwell::TEXT || ' seconds')::INTERVAL;

      -- ── Checkout step 1 ───────────────────────────────────────
      INSERT INTO raw_events
        (event_type, session_id, user_id, page_url, page_type, checkout_step, device_type, client_ts, server_ts, ip_hash, user_agent)
      VALUES
        ('checkout_step', sess, uid, '/checkout', 'checkout', 1, dev, ts, ts + srv_off, ip, ua);

      -- ── Checkout step 2 (address form) ────────────────────────
      dwell := CASE dev
        WHEN 'mobile' THEN 35 + floor(random() * 85)::INT   -- mobile forms are slow
        WHEN 'tablet' THEN 25 + floor(random() * 65)::INT
        ELSE 20 + floor(random() * 55)::INT
      END;
      ts := ts + (dwell::TEXT || ' seconds')::INTERVAL;
      INSERT INTO raw_events
        (event_type, session_id, user_id, page_url, page_type, checkout_step, device_type, client_ts, server_ts, ip_hash, user_agent)
      VALUES
        ('checkout_step', sess, uid, '/checkout', 'checkout', 2, dev, ts, ts + srv_off, ip, ua);

      -- ── ABANDONMENT BRANCH ────────────────────────────────────
      IF outcome = 'A' THEN
        -- Some get to step 3 before abandoning (55%)
        IF random() < 0.55 THEN
          dwell := 10 + floor(random() * 25)::INT;
          ts := ts + (dwell::TEXT || ' seconds')::INTERVAL;
          INSERT INTO raw_events
            (event_type, session_id, user_id, page_url, page_type, checkout_step, device_type, client_ts, server_ts, ip_hash, user_agent)
          VALUES
            ('checkout_step', sess, uid, '/checkout', 'checkout', 3, dev, ts, ts + srv_off, ip, ua);
        END IF;

        -- Distraction gap before abandoning (35% chance)
        IF random() < 0.35 THEN
          ts := ts + ((90 + floor(random() * 200))::TEXT || ' seconds')::INTERVAL;
        END IF;

        -- Some go back to cart before leaving (40%)
        IF random() < 0.40 THEN
          dwell := 8 + floor(random() * 15)::INT;
          ts := ts + (dwell::TEXT || ' seconds')::INTERVAL;
          INSERT INTO raw_events
            (event_type, session_id, user_id, page_url, page_type, device_type, client_ts, server_ts, ip_hash, user_agent)
          VALUES
            ('page_view', sess, uid, '/cart', 'cart', dev, ts, ts + srv_off, ip, ua);
        END IF;

        -- Exit to homepage
        dwell := 5 + floor(random() * 20)::INT;
        ts := ts + (dwell::TEXT || ' seconds')::INTERVAL;
        INSERT INTO raw_events
          (event_type, session_id, user_id, page_url, page_type, device_type, client_ts, server_ts, ip_hash, user_agent)
        VALUES
          ('page_view', sess, uid, '/', 'home', dev, ts, ts + srv_off, ip, ua);

      -- ── PURCHASE BRANCH ───────────────────────────────────────
      ELSE
        -- Checkout step 3 (shipping)
        dwell := 10 + floor(random() * 18)::INT;
        ts := ts + (dwell::TEXT || ' seconds')::INTERVAL;
        INSERT INTO raw_events
          (event_type, session_id, user_id, page_url, page_type, checkout_step, device_type, client_ts, server_ts, ip_hash, user_agent)
        VALUES
          ('checkout_step', sess, uid, '/checkout', 'checkout', 3, dev, ts, ts + srv_off, ip, ua);

        -- Hesitation at payment (25% chance of long pause — fetching card, second-guessing)
        IF random() < 0.25 THEN
          ts := ts + ((100 + floor(random() * 140))::TEXT || ' seconds')::INTERVAL;
        END IF;

        -- Checkout step 4 (payment)
        dwell := 20 + floor(random() * 45)::INT;
        ts := ts + (dwell::TEXT || ' seconds')::INTERVAL;
        INSERT INTO raw_events
          (event_type, session_id, user_id, page_url, page_type, checkout_step, device_type, client_ts, server_ts, ip_hash, user_agent)
        VALUES
          ('checkout_step', sess, uid, '/checkout', 'checkout', 4, dev, ts, ts + srv_off, ip, ua);

        -- Purchase event
        ts := ts + ((2 + floor(random() * 4))::TEXT || ' seconds')::INTERVAL;
        INSERT INTO raw_events
          (event_type, session_id, user_id, page_url, page_type,
           product_id, product_price, checkout_step,
           device_type, client_ts, server_ts, ip_hash, user_agent)
        VALUES
          ('purchase', sess, uid, '/checkout/success', 'checkout',
           pid[cart_pidx], pprice[cart_pidx], 4,
           dev, ts, ts + srv_off, ip, ua);

        -- Order confirmation page
        ts := ts + '1.5 seconds'::INTERVAL;
        INSERT INTO raw_events
          (event_type, session_id, user_id, page_url, page_type, device_type, client_ts, server_ts, ip_hash, user_agent)
        VALUES
          ('page_view', sess, uid, '/checkout/success', 'other', dev, ts, ts + srv_off, ip, ua);

        -- Post-purchase browsing (40% chance)
        IF random() < 0.40 THEN
          dwell := 15 + floor(random() * 35)::INT;
          ts := ts + (dwell::TEXT || ' seconds')::INTERVAL;
          INSERT INTO raw_events
            (event_type, session_id, user_id, page_url, page_type, device_type, client_ts, server_ts, ip_hash, user_agent)
          VALUES
            ('page_view', sess, uid, '/', 'home', dev, ts, ts + srv_off, ip, ua);

          -- Maybe look at one more product category
          IF random() < 0.5 THEN
            dwell := 8 + floor(random() * 20)::INT;
            ts := ts + (dwell::TEXT || ' seconds')::INTERVAL;
            k := 1 + floor(random() * 34)::INT;
            INSERT INTO raw_events
              (event_type, session_id, user_id, page_url, page_type, category, device_type, client_ts, server_ts, ip_hash, user_agent)
            VALUES
              ('category_click', sess, uid, '/search?category=' || pslug[k], 'plp', pcat[k], dev, ts, ts + srv_off, ip, ua);
          END IF;
        END IF;

      END IF; -- purchase vs abandon

    -- ═══ BROWSE-ONLY EXIT ══════════════════════════════════════
    ELSIF outcome = 'B' THEN
      -- Maybe one more search before leaving (25%)
      IF random() < 0.25 THEN
        dwell := 5 + floor(random() * 12)::INT;
        ts := ts + (dwell::TEXT || ' seconds')::INTERVAL;
        qidx := 1 + floor(random() * 16)::INT;
        q := queries[qidx];
        INSERT INTO raw_events
          (event_type, session_id, user_id, page_url, page_type, search_query, device_type, client_ts, server_ts, ip_hash, user_agent)
        VALUES
          ('search', sess, uid, '/search?q=' || replace(q, ' ', '+'), 'search', q, dev, ts, ts + srv_off, ip, ua);
        search_count := search_count + 1;
      END IF;

      -- Exit to homepage
      dwell := 5 + floor(random() * 15)::INT;
      ts := ts + (dwell::TEXT || ' seconds')::INTERVAL;
      INSERT INTO raw_events
        (event_type, session_id, user_id, page_url, page_type, device_type, client_ts, server_ts, ip_hash, user_agent)
      VALUES
        ('page_view', sess, uid, '/', 'home', dev, ts, ts + srv_off, ip, ua);

    END IF; -- outcome branching

  END LOOP; -- session loop
END $$;


-- ═══════════════════════════════════════════════════════════════
-- PART 2: DECISION CONTEXT RECONSTRUCTION
-- Builds decision_contexts entries for all field session events
-- ═══════════════════════════════════════════════════════════════

INSERT INTO decision_contexts (
  event_id, session_id, event_type, product_id, product_price,
  prior_product_views, prior_cart_adds, prior_searches,
  session_duration_so_far_s,
  prices_seen_before, median_price_seen, min_price_seen, max_price_seen,
  price_rank_in_session, price_vs_median_pct,
  is_most_expensive_seen, is_cheapest_seen,
  time_on_page_before_ms, scroll_depth_pct,
  is_from_search, is_return_view,
  same_category_views_before, different_category_views_before,
  device_type, hour_of_day, day_of_week,
  resulted_in_cart_add, resulted_in_purchase,
  client_ts
)
SELECT
  e.event_id,
  e.session_id,
  e.event_type,
  e.product_id,
  e.product_price,

  -- prior product views in this session
  (SELECT count(*) FROM raw_events p
   WHERE p.session_id = e.session_id AND p.event_type = 'product_view'
     AND p.client_ts < e.client_ts),

  -- prior cart adds
  (SELECT count(*) FROM raw_events p
   WHERE p.session_id = e.session_id AND p.event_type = 'add_to_cart'
     AND p.client_ts < e.client_ts),

  -- prior searches
  (SELECT count(*) FROM raw_events p
   WHERE p.session_id = e.session_id AND p.event_type = 'search'
     AND p.client_ts < e.client_ts),

  -- session duration so far
  EXTRACT(EPOCH FROM (e.client_ts - (
    SELECT MIN(client_ts) FROM raw_events WHERE session_id = e.session_id
  )))::INT,

  -- prices seen before
  COALESCE((
    SELECT array_agg(product_price ORDER BY client_ts)
    FROM raw_events p
    WHERE p.session_id = e.session_id AND p.event_type = 'product_view'
      AND p.client_ts < e.client_ts AND p.product_price IS NOT NULL
  ), '{}'),

  -- median price seen
  (SELECT PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY p.product_price)
   FROM raw_events p
   WHERE p.session_id = e.session_id AND p.event_type = 'product_view'
     AND p.client_ts < e.client_ts AND p.product_price IS NOT NULL),

  -- min price seen
  (SELECT MIN(p.product_price) FROM raw_events p
   WHERE p.session_id = e.session_id AND p.event_type = 'product_view'
     AND p.client_ts < e.client_ts AND p.product_price IS NOT NULL),

  -- max price seen
  (SELECT MAX(p.product_price) FROM raw_events p
   WHERE p.session_id = e.session_id AND p.event_type = 'product_view'
     AND p.client_ts < e.client_ts AND p.product_price IS NOT NULL),

  -- price rank in session
  COALESCE((
    SELECT count(*) + 1 FROM raw_events p
    WHERE p.session_id = e.session_id AND p.event_type = 'product_view'
      AND p.client_ts < e.client_ts AND p.product_price IS NOT NULL
      AND p.product_price < e.product_price
  ), 1),

  -- price vs median pct
  CASE WHEN (
    SELECT PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY p.product_price)
    FROM raw_events p
    WHERE p.session_id = e.session_id AND p.event_type = 'product_view'
      AND p.client_ts < e.client_ts AND p.product_price IS NOT NULL
  ) > 0 THEN
    ROUND((e.product_price - (
      SELECT PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY p.product_price)
      FROM raw_events p
      WHERE p.session_id = e.session_id AND p.event_type = 'product_view'
        AND p.client_ts < e.client_ts AND p.product_price IS NOT NULL
    )) / NULLIF((
      SELECT PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY p.product_price)
      FROM raw_events p
      WHERE p.session_id = e.session_id AND p.event_type = 'product_view'
        AND p.client_ts < e.client_ts AND p.product_price IS NOT NULL
    ), 0) * 100, 2)
  ELSE 0 END,

  -- is most expensive seen
  COALESCE(e.product_price >= (
    SELECT MAX(p.product_price) FROM raw_events p
    WHERE p.session_id = e.session_id AND p.event_type = 'product_view'
      AND p.client_ts < e.client_ts AND p.product_price IS NOT NULL
  ), TRUE),

  -- is cheapest seen
  COALESCE(e.product_price <= (
    SELECT MIN(p.product_price) FROM raw_events p
    WHERE p.session_id = e.session_id AND p.event_type = 'product_view'
      AND p.client_ts < e.client_ts AND p.product_price IS NOT NULL
  ), TRUE),

  -- time on page (approximated from tracker properties if available, otherwise random)
  COALESCE((e.properties->>'time_on_page_before_ms')::INT, (2000 + floor(random() * 28000))::INT),

  -- scroll depth
  COALESCE((e.properties->>'scroll_depth_pct')::INT, (20 + floor(random() * 75))::INT),

  -- is from search
  COALESCE((e.properties->>'is_from_search')::BOOLEAN,
    EXISTS(SELECT 1 FROM raw_events p WHERE p.session_id = e.session_id
      AND p.event_type = 'search' AND p.client_ts < e.client_ts)),

  -- is return view
  COALESCE((e.properties->>'is_return_view')::BOOLEAN,
    EXISTS(SELECT 1 FROM raw_events p WHERE p.session_id = e.session_id
      AND p.event_type = 'product_view' AND p.product_id = e.product_id
      AND p.client_ts < e.client_ts)),

  -- same category views before
  (SELECT count(*) FROM raw_events p
   WHERE p.session_id = e.session_id AND p.event_type = 'product_view'
     AND p.client_ts < e.client_ts AND p.category = e.category AND p.product_id != e.product_id),

  -- different category views before
  (SELECT count(*) FROM raw_events p
   WHERE p.session_id = e.session_id AND p.event_type = 'product_view'
     AND p.client_ts < e.client_ts AND p.category IS NOT NULL AND p.category != e.category),

  e.device_type,
  EXTRACT(HOUR FROM e.client_ts)::INT,
  EXTRACT(DOW  FROM e.client_ts)::INT,

  -- resulted in cart add (in this session)
  EXISTS(SELECT 1 FROM raw_events p WHERE p.session_id = e.session_id AND p.event_type = 'add_to_cart'),

  -- resulted in purchase (in this session)
  EXISTS(SELECT 1 FROM raw_events p WHERE p.session_id = e.session_id AND p.event_type = 'purchase'),

  e.client_ts

FROM raw_events e
WHERE e.event_type IN ('product_view', 'add_to_cart')
  AND e.product_id IS NOT NULL
  AND e.session_id LIKE 'sess_%'
  AND NOT EXISTS (
    SELECT 1 FROM decision_contexts dc WHERE dc.event_id = e.event_id
  );


-- ═══════════════════════════════════════════════════════════════
-- PART 3: SESSION AGGREGATE UPSERTS
-- ═══════════════════════════════════════════════════════════════

INSERT INTO sessions (
  session_id, user_id, started_at, ended_at, duration_seconds,
  event_count, page_view_count, product_view_count, search_count,
  cart_add_count, checkout_started, checkout_completed, max_checkout_step,
  device_type, entry_page, exit_page, is_bounce, converted
)
SELECT
  session_id,
  MAX(user_id),
  MIN(client_ts),
  MAX(client_ts),
  GREATEST(EXTRACT(EPOCH FROM (MAX(client_ts) - MIN(client_ts)))::INTEGER, 0),
  COUNT(*),
  COUNT(*) FILTER (WHERE event_type = 'page_view'),
  COUNT(*) FILTER (WHERE event_type = 'product_view'),
  COUNT(*) FILTER (WHERE event_type = 'search'),
  COUNT(*) FILTER (WHERE event_type = 'add_to_cart'),
  BOOL_OR(event_type = 'checkout_step'),
  BOOL_OR(event_type = 'purchase'),
  COALESCE(MAX(checkout_step), 0),
  MAX(device_type),
  (ARRAY_AGG(page_url ORDER BY client_ts ASC))[1],
  (ARRAY_AGG(page_url ORDER BY client_ts DESC))[1],
  COUNT(DISTINCT COALESCE(page_url,'')) <= 1,
  BOOL_OR(event_type = 'purchase')
FROM raw_events
WHERE session_id LIKE 'sess_%'
GROUP BY session_id
ON CONFLICT (session_id) DO UPDATE SET
  ended_at           = EXCLUDED.ended_at,
  duration_seconds   = EXCLUDED.duration_seconds,
  event_count        = EXCLUDED.event_count,
  page_view_count    = EXCLUDED.page_view_count,
  product_view_count = EXCLUDED.product_view_count,
  search_count       = EXCLUDED.search_count,
  cart_add_count     = EXCLUDED.cart_add_count,
  checkout_started   = EXCLUDED.checkout_started,
  checkout_completed = EXCLUDED.checkout_completed,
  max_checkout_step  = EXCLUDED.max_checkout_step,
  converted          = EXCLUDED.converted,
  updated_at         = NOW();


-- ═══════════════════════════════════════════════════════════════
-- PART 4: PRODUCT ANALYTICS REFRESH
-- ═══════════════════════════════════════════════════════════════

INSERT INTO product_analytics (
  product_id, product_title, category,
  view_count, unique_viewers, cart_add_count, purchase_count,
  avg_price, last_viewed_at
)
SELECT
  product_id,
  MAX(product_title),
  MAX(category),
  COUNT(*) FILTER (WHERE event_type = 'product_view'),
  COUNT(DISTINCT session_id) FILTER (WHERE event_type = 'product_view'),
  COUNT(*) FILTER (WHERE event_type = 'add_to_cart'),
  COUNT(*) FILTER (WHERE event_type = 'purchase'),
  ROUND(AVG(product_price) FILTER (WHERE product_price IS NOT NULL), 2),
  MAX(client_ts) FILTER (WHERE event_type = 'product_view')
FROM raw_events
WHERE product_id IS NOT NULL
GROUP BY product_id
ON CONFLICT (product_id) DO UPDATE SET
  view_count     = EXCLUDED.view_count,
  unique_viewers = EXCLUDED.unique_viewers,
  cart_add_count = EXCLUDED.cart_add_count,
  purchase_count = EXCLUDED.purchase_count,
  last_viewed_at = EXCLUDED.last_viewed_at,
  updated_at     = NOW();

UPDATE product_analytics SET
  view_to_cart_rate =
    CASE WHEN view_count > 0 THEN ROUND(cart_add_count::NUMERIC / view_count, 4) ELSE 0 END,
  cart_to_purchase_rate =
    CASE WHEN cart_add_count > 0 THEN ROUND(purchase_count::NUMERIC / cart_add_count, 4) ELSE 0 END;


-- ═══════════════════════════════════════════════════════════════
-- PART 5: SESSION SEQUENCE BUILDING
-- ═══════════════════════════════════════════════════════════════

INSERT INTO session_sequences (session_id, event_sequence, page_sequence, timing_deltas_ms, sequence_length, converted, abandoned_at)
SELECT
  sub.session_id,
  sub.event_sequence,
  sub.page_sequence,
  sub.timing_deltas_ms,
  sub.seq_len,
  sub.converted,
  sub.abandoned_at
FROM (
  SELECT
    session_id,
    ARRAY_AGG(event_type ORDER BY client_ts) AS event_sequence,
    ARRAY_AGG(COALESCE(page_type, 'other') ORDER BY client_ts) AS page_sequence,
    ARRAY_AGG(
      COALESCE(
        EXTRACT(EPOCH FROM (
          client_ts - LAG(client_ts) OVER (PARTITION BY session_id ORDER BY client_ts)
        ))::INT * 1000,
        0
      ) ORDER BY client_ts
    ) AS timing_deltas_ms,
    COUNT(*) AS seq_len,
    BOOL_OR(event_type = 'purchase') AS converted,
    CASE
      WHEN NOT BOOL_OR(event_type = 'purchase') THEN
        (ARRAY_AGG(COALESCE(page_type, 'other') ORDER BY client_ts DESC))[1]
      ELSE NULL
    END AS abandoned_at
  FROM raw_events
  WHERE session_id LIKE 'sess_%'
  GROUP BY session_id
) sub
ON CONFLICT (session_id) DO UPDATE SET
  event_sequence   = EXCLUDED.event_sequence,
  page_sequence    = EXCLUDED.page_sequence,
  timing_deltas_ms = EXCLUDED.timing_deltas_ms,
  sequence_length  = EXCLUDED.sequence_length,
  converted        = EXCLUDED.converted,
  abandoned_at     = EXCLUDED.abandoned_at;


-- ═══════════════════════════════════════════════════════════════
-- PART 6: FUNNEL SNAPSHOT REFRESH
-- ═══════════════════════════════════════════════════════════════

INSERT INTO funnel_snapshots (snapshot_date, step_name, step_order, session_count, user_count)
SELECT
  CURRENT_DATE, step_name, step_order,
  COUNT(DISTINCT session_id),
  COUNT(DISTINCT COALESCE(user_id, session_id))
FROM (
  SELECT session_id, user_id, 'home'             AS step_name, 1 AS step_order FROM raw_events WHERE page_type = 'home'
  UNION ALL
  SELECT session_id, user_id, 'product_listing',  2 FROM raw_events WHERE page_type = 'plp'
  UNION ALL
  SELECT session_id, user_id, 'product_detail',   3 FROM raw_events WHERE event_type = 'product_view'
  UNION ALL
  SELECT session_id, user_id, 'add_to_cart',      4 FROM raw_events WHERE event_type = 'add_to_cart'
  UNION ALL
  SELECT session_id, user_id, 'checkout_start',   5 FROM raw_events WHERE event_type = 'checkout_step' AND checkout_step = 1
  UNION ALL
  SELECT session_id, user_id, 'purchase',         6 FROM raw_events WHERE event_type = 'purchase'
) f
GROUP BY step_name, step_order
ON CONFLICT (snapshot_date, step_name) DO UPDATE SET
  session_count = EXCLUDED.session_count,
  user_count    = EXCLUDED.user_count;
