// ElevenLabs Conversational AI voice agent for FPV Drone Simulator
// Uses the @11labs/client WebSocket SDK for low-latency voice conversations.

const ELEVENLABS_AGENT_ID = 'YOUR_AGENT_ID'; // Replace with your ElevenLabs Agent ID

export class VapiAgent {
  constructor() {
    this.conversation = null;
    this.isCallActive = false;
    this._buildUI();
    this._loadSDK();
  }

  _buildUI() {
    this.btn = document.createElement('button');
    this.btn.id = 'vapi-btn';
    this.btn.innerHTML = `<span class="vapi-icon">🎙️</span><span class="vapi-label">CO-PILOT</span>`;
    this.btn.title = 'Talk to AI Co-Pilot (ElevenLabs)';
    this.btn.addEventListener('click', () => this._toggle());
    document.body.appendChild(this.btn);

    this.status = document.createElement('div');
    this.status.id = 'vapi-status';
    this.status.className = 'vapi-status hidden';
    document.body.appendChild(this.status);
  }

  _loadSDK() {
    // Load ElevenLabs Conversational AI client from CDN (UMD bundle)
    const script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/@11labs/client@latest/dist/index.umd.js';
    script.onload = () => this._setStatus('', 'hidden');
    script.onerror = () => this._setStatus('SDK load failed', 'error');
    document.head.appendChild(script);
  }

  async _toggle() {
    if (this.isCallActive) {
      await this._stopCall();
    } else {
      await this._startCall();
    }
  }

  async _startCall() {
    if (!window.ElevenLabsClient && !window['@11labs/client']) {
      this._setStatus('SDK not ready — try again', 'error');
      return;
    }

    const ElevenLabs = window.ElevenLabsClient || window['@11labs/client'];
    const Conversation = ElevenLabs?.Conversation || ElevenLabs?.default?.Conversation;

    if (!Conversation) {
      this._setStatus('SDK load failed', 'error');
      return;
    }

    this._setStatus('Connecting...', 'loading');
    this.btn.disabled = true;

    try {
      this.conversation = await Conversation.startSession({
        agentId: ELEVENLABS_AGENT_ID,

        onConnect: () => {
          this.isCallActive = true;
          this.btn.disabled = false;
          this.btn.classList.add('active');
          this._setStatus('Co-pilot connected', 'active');
        },

        onDisconnect: () => {
          this.isCallActive = false;
          this.btn.disabled = false;
          this.btn.classList.remove('active');
          this._setStatus('', 'hidden');
          this.conversation = null;
        },

        onError: (msg) => {
          console.error('[ElevenLabs]', msg);
          this._setStatus('Error — check Agent ID', 'error');
          this.isCallActive = false;
          this.btn.disabled = false;
          this.btn.classList.remove('active');
        },

        onModeChange: ({ mode }) => {
          if (!this.isCallActive) return;
          if (mode === 'speaking') {
            this._setStatus('Co-pilot speaking...', 'speaking');
          } else {
            this._setStatus('Listening...', 'listening');
          }
        },
      });
    } catch (e) {
      console.error('[ElevenLabs start]', e);
      this._setStatus('Failed to connect', 'error');
      this.btn.disabled = false;
    }
  }

  async _stopCall() {
    if (this.conversation) {
      await this.conversation.endSession();
    }
  }

  _setStatus(text, state) {
    this.status.textContent = text;
    this.status.className = `vapi-status ${state === 'hidden' ? 'hidden' : ''}`;
    this.status.dataset.state = state;
  }
}
