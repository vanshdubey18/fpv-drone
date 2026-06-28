// Vapi voice agent for FPV Drone Simulator
// Provides an AI co-pilot you can talk to for tips, controls, and commands.

const VAPI_PUBLIC_KEY = 'YOUR_VAPI_PUBLIC_KEY'; // Replace with your Vapi public key
const ASSISTANT_CONFIG = {
  name: 'FPV Co-Pilot',
  voice: {
    provider: '11labs',
    voiceId: 'pNInz6obpgDQGcFmaJgB', // Adam — clear, neutral
  },
  model: {
    provider: 'anthropic',
    model: 'claude-haiku-4-5-20251001',
    messages: [
      {
        role: 'system',
        content: `You are an FPV drone racing co-pilot AI embedded in a browser-based drone simulator.
Your job is to help the pilot with:
- Tips on acro mode flying (no self-leveling, tilt first then throttle, small inputs)
- Gate passing and freestyle tricks
- Explaining controls: Left stick = throttle (up/down) & yaw (L/R), Right stick = pitch (up/down) & roll (L/R)
- Motivating and coaching the pilot
- Answering questions about the simulator (VIEW button toggles FPV/chase cam, RESET respawns, RATES changes sensitivity)

When the pilot says "reset" or "respawn", confirm you heard them and mention they can press RESET or R.
When they say "switch view" or "change camera", mention VIEW button or V key.
When they ask about settings/rates, mention ⚙ RATES button or T key.

Be concise, energetic, and use FPV culture language. Keep responses under 3 sentences unless asked for more detail.`
      }
    ],
    temperature: 0.7,
  },
  firstMessage: "Co-pilot online! I'm ready to help you rip some gates. What do you need?",
};

export class VapiAgent {
  constructor() {
    this.vapi = null;
    this.isCallActive = false;
    this.isMuted = false;
    this._buildUI();
    this._loadSDK();
  }

  _buildUI() {
    // Floating mic button
    this.btn = document.createElement('button');
    this.btn.id = 'vapi-btn';
    this.btn.innerHTML = `<span class="vapi-icon">🎙️</span><span class="vapi-label">CO-PILOT</span>`;
    this.btn.title = 'Talk to AI Co-Pilot';
    this.btn.addEventListener('click', () => this._toggle());
    document.body.appendChild(this.btn);

    // Status indicator
    this.status = document.createElement('div');
    this.status.id = 'vapi-status';
    this.status.className = 'vapi-status hidden';
    document.body.appendChild(this.status);
  }

  _loadSDK() {
    // Load Vapi Web SDK from CDN
    const script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/@vapi-ai/web@latest/dist/vapi.js';
    script.onload = () => this._initVapi();
    script.onerror = () => this._setStatus('SDK load failed', 'error');
    document.head.appendChild(script);
  }

  _initVapi() {
    if (!window.Vapi) {
      this._setStatus('Vapi not available', 'error');
      return;
    }
    this.vapi = new window.Vapi(VAPI_PUBLIC_KEY);

    this.vapi.on('call-start', () => {
      this.isCallActive = true;
      this.btn.classList.add('active');
      this._setStatus('Co-pilot connected', 'active');
    });

    this.vapi.on('call-end', () => {
      this.isCallActive = false;
      this.btn.classList.remove('active', 'muted');
      this._setStatus('', 'hidden');
    });

    this.vapi.on('speech-start', () => {
      this._setStatus('Co-pilot speaking...', 'speaking');
    });

    this.vapi.on('speech-end', () => {
      if (this.isCallActive) this._setStatus('Listening...', 'listening');
    });

    this.vapi.on('error', (err) => {
      console.error('[Vapi]', err);
      this._setStatus('Error — check API key', 'error');
      this.isCallActive = false;
      this.btn.classList.remove('active');
    });
  }

  async _toggle() {
    if (!this.vapi) {
      this._setStatus('Loading SDK...', 'loading');
      return;
    }

    if (this.isCallActive) {
      this.vapi.stop();
    } else {
      this._setStatus('Connecting...', 'loading');
      try {
        await this.vapi.start(ASSISTANT_CONFIG);
      } catch (e) {
        console.error('[Vapi start]', e);
        this._setStatus('Failed to connect', 'error');
      }
    }
  }

  _setStatus(text, state) {
    this.status.textContent = text;
    this.status.className = `vapi-status ${state === 'hidden' ? 'hidden' : ''}`;
    this.status.dataset.state = state;
  }
}
