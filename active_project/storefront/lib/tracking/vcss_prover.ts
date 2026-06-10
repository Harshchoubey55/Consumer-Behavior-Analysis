/**
 * VCSS Prover Orchestrator
 * Manages the local cryptographic state (Chained State Root) and 
 * communicates with the background Web Worker for proof generation.
 */

export interface SignedEvent {
  event_id: string;
  signature: string;
  state_root: string;
}

const STORAGE_KEY = '_ba_vcss_log';

export const vcssProver = {
  /**
   * Append new signed events from the server to the local log.
   */
  appendSignatures(signatures: SignedEvent[]): void {
    if (typeof window === 'undefined' || !signatures || signatures.length === 0) return;
    
    try {
      const existing = JSON.parse(sessionStorage.getItem(STORAGE_KEY) || '[]');
      const updated = [...existing, ...signatures];
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    } catch (e) {
      console.warn('Failed to append VCSS signatures', e);
    }
  },

  /**
   * Triggers the Optimistic UI proof generation in the background.
   */
  async proveAndSettle(sessionId: string, intentVector: number[]): Promise<void> {
    if (typeof window === 'undefined') return;

    return new Promise((resolve, reject) => {
      try {
        const eventLog = JSON.parse(sessionStorage.getItem(STORAGE_KEY) || '[]');
        if (eventLog.length === 0) {
          resolve(); // Nothing to prove
          return;
        }

        const worker = new Worker('/vcss-worker.js');
        
        worker.onmessage = async (e) => {
          const { success, proof, final_state_root } = e.data;
          
          if (!success) {
            console.error('[VCSS] Proving failed locally', e.data.error);
            reject(new Error(e.data.error));
            return;
          }

          // Submit the proof for settlement
          const ANALYTICS_API = process.env.NEXT_PUBLIC_ANALYTICS_API_URL || 'http://localhost:3001';
          try {
            const res = await fetch(`${ANALYTICS_API}/api/verify-proof`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                session_id: sessionId,
                intent_vector: intentVector,
                claimed_state_root: final_state_root,
                proof_valid: proof,
              }),
            });
            const data = await res.json();
            if (!res.ok || data.slashed) {
              console.error('[VCSS] Server rejected proof or Omission Attack detected. Slashing session.');
              // Here we would dispatch an event to rollback the UI if necessary
              window.dispatchEvent(new CustomEvent('vcss-slashed'));
            } else {
              console.log('[VCSS] Settlement successful!');
            }
          } catch (err) {
            console.error('[VCSS] Settlement network error', err);
          } finally {
            resolve();
          }
        };

        worker.postMessage({ eventLog });
        
      } catch (e) {
        console.error('Failed to trigger VCSS Prover', e);
        reject(e);
      }
    });
  }
};
