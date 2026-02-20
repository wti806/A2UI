import { LitElement, html, css, nothing } from "lit";
import { SignalWatcher } from "@lit-labs/signals";
import { customElement, state } from "lit/decorators.js";
import { provide } from "@lit/context";
import { v0_8 } from "@a2ui/lit";
import * as UI from "@a2ui/lit/ui";
import { theme as uiTheme } from "./theme/default-theme.js";

// Import lit UI components if needed
import "@a2ui/lit/ui";

// Replace this with your actual Authorization token (e.g. "Bearer ya29...")
const AUTH_TOKEN = "Bearer xxx";

interface ChatMessage {
  id: string;
  role: "user" | "backend";
  text?: string;
  hasA2uiPayload?: boolean;
}

@customElement("a2ui-chat")
export class A2UIChatApp extends SignalWatcher(LitElement) {
  @provide({ context: UI.Context.themeContext })
  theme: v0_8.Types.Theme = uiTheme;

  @state()
  messages: ChatMessage[] = [];

  @state()
  isSending = false;

  get inputEl(): HTMLInputElement {
    return this.renderRoot?.querySelector('input[type="text"]') as HTMLInputElement;
  }

  get chatHistoryEl(): HTMLDivElement {
    return this.renderRoot?.querySelector('.chat-history') as HTMLDivElement;
  }

  static styles = css`
    :host {
      display: flex;
      flex-direction: column;
      height: 100%;
      background: #ffffff;
      font-family: 'Outfit', sans-serif;
    }

    .header {
      padding: 16px 24px;
      border-bottom: 1px solid #e2e2e2;
      font-size: 1.25rem;
      font-weight: 600;
      color: #1b1b1b;
      flex-shrink: 0;
    }

    .chat-history {
      flex: 1;
      min-height: 0;
      overflow-y: auto;
      padding: 24px;
      display: flex;
      flex-direction: column;
      gap: 16px;
    }

    .message {
      max-width: 90%;
      padding: 12px 16px;
      border-radius: 12px;
      line-height: 1.5;
    }

    .message.user {
      align-self: flex-end;
      background: #137fec;
      color: white;
      border-bottom-right-radius: 4px;
    }

    .message.backend {
      align-self: flex-start;
      background: #f1f1f1;
      color: #1b1b1b;
      border-bottom-left-radius: 4px;
    }

    .a2ui-container {
      margin-top: 12px;
      padding: 12px;
      background: white;
      border: 1px solid #e2e2e2;
      border-radius: 8px;
      overflow-x: auto;
      max-width: 100%;
    }

    .input-area {
      padding: 16px 24px;
      border-top: 1px solid #e2e2e2;
      display: flex;
      gap: 12px;
      align-items: center;
      flex-shrink: 0;
    }

    input[type="text"] {
      flex: 1;
      padding: 12px 16px;
      border: 1px solid #c6c6c6;
      border-radius: 24px;
      font-size: 1rem;
      font-family: inherit;
      outline: none;
    }

    input[type="text"]:focus {
      border-color: #137fec;
    }

    button {
      background: #137fec;
      color: white;
      border: none;
      border-radius: 24px;
      padding: 12px 24px;
      font-size: 1rem;
      font-family: inherit;
      cursor: pointer;
      font-weight: 500;
    }

    button:hover {
      background: #0f6ab8;
    }

    button:disabled {
      background: #c6c6c6;
      cursor: not-allowed;
    }
  `;

  #processor = v0_8.Data.createSignalA2uiMessageProcessor();

  constructor() {
    super();
    this.addEventListener('a2uiaction', this.#handleA2uiAction.bind(this) as EventListener);
    window.addEventListener('a2uiaction', (e) => {
      console.log("WINDOW RECEIVED A2UIACTION", e);
    });
  }

  async #handleSend() {
    const text = this.inputEl.value.trim();
    if (!text || this.isSending) return;
    this.inputEl.value = "";
    await this.#sendMessage(text);
  }

  async #sendMessage(text: string, displayText?: string) {
    // Add user message
    const userMsgId = crypto.randomUUID();
    this.messages = [...this.messages, { id: userMsgId, role: "user", text: displayText ?? text }];
    this.isSending = true;

    this.requestUpdate();
    await this.updateComplete;
    this.#scrollToBottom();

    const replyId = crypto.randomUUID();
    let responseText = "Sorry, failed to get a response.";
    let a2uiMessages: any[] = []; // Explicitly use any to avoid Lit type errors locally

    try {
      const response = await fetch("https://autopush-ces-googleapis.sandbox.google.com/v1beta/projects/df-wti-test2/locations/us-east1/apps/be6ca3e3-073e-45cf-8cd1-719c486182f1/sessions/wti004:runSession", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": AUTH_TOKEN
        },
        body: JSON.stringify({
          inputs: [{ text }]
        })
      });

      if (response.ok) {
        const data = await response.json();
        const rawText = data.outputs?.[0]?.text;

        if (rawText) {
          const parts = rawText.split("---a2ui_JSON---");
          responseText = parts[0].trim() || "Here is the response:";

          if (parts.length > 1) {
            try {
              a2uiMessages = JSON.parse(parts[1].trim());
              // Patch surfaceId in the payloads mapping "default" surface to the unique replyId
              for (const msg of a2uiMessages) {
                if (msg.beginRendering) msg.beginRendering.surfaceId = replyId;
                if (msg.surfaceUpdate) msg.surfaceUpdate.surfaceId = replyId;
                if (msg.dataModelUpdate) msg.dataModelUpdate.surfaceId = replyId;
                if (msg.deleteSurface) msg.deleteSurface.surfaceId = replyId;
              }
            } catch (e) {
              console.error("Failed to parse A2UI JSON payload:", e);
              responseText += "\\n\\n(Error: Received an invalid A2UI payload)";
            }
          }
        }
      } else {
        console.error("REST API error:", response.status, response.statusText);
        responseText = `Error: ${response.status} ${response.statusText}`;
      }
    } catch (e) {
      console.error("Fetch error:", e);
      responseText = `Fetch error: ${e}`;
    }

    if (a2uiMessages.length > 0) {
      this.#processor.processMessages(a2uiMessages);
    }

    this.messages = [
      ...this.messages,
      {
        id: replyId,
        role: "backend",
        text: responseText,
        hasA2uiPayload: a2uiMessages.length > 0,
      }
    ];

    this.isSending = false;
    this.requestUpdate();
    await this.updateComplete;
    this.#scrollToBottom();
  }

  #handleKeyDown(e: KeyboardEvent) {
    if (e.key === "Enter") {
      this.#handleSend();
    }
  }

  #scrollToBottom() {
    if (this.chatHistoryEl) {
      this.chatHistoryEl.scrollTop = this.chatHistoryEl.scrollHeight;
    }
  }

  render() {
    return html`
      <div class="header">A2UI Chat Interface</div>
      
      <div class="chat-history">
        ${this.messages.length === 0 ? html`
          <div style="text-align: center; color: #777; margin-top: 40px;">
            Start a conversation...
          </div>
        ` : nothing}
        
        ${this.messages.map(msg => html`
          <div class="message ${msg.role}">
            ${msg.text ? html`<div>${msg.text}</div>` : nothing}
            ${msg.hasA2uiPayload ? this.#renderA2uiSurface(msg.id) : nothing}
          </div>
        `)}
      </div>

      <div class="input-area">
        <input 
          type="text" 
          placeholder="Type a message..." 
          @keydown=${this.#handleKeyDown}
          ?disabled=${this.isSending}
        />
        <button 
          @click=${this.#handleSend}
          ?disabled=${this.isSending}
        >Send</button>
      </div>
    `;
  }

  #renderA2uiSurface(surfaceId: string) {
    const surfaces = this.#processor.getSurfaces();
    const surfaceObj = surfaces.get(surfaceId);

    if (!surfaceObj) return nothing;

    return html`
      <div class="a2ui-container">
        <a2ui-surface
          .surfaceId=${surfaceId}
          .surface=${surfaceObj}
          .processor=${this.#processor}
        ></a2ui-surface>
      </div>
    `;
  }

  #resolveA2uiValue(val: any, surfaceObj: any, dataContextPath: string): any {
    if (val == null) return val;
    if (val.literalString !== undefined) return val.literalString;
    if (val.literalNumber !== undefined) return val.literalNumber;
    if (val.literalBoolean !== undefined) return val.literalBoolean;
    if (val.path && (surfaceObj as any)?.dataModel) {
      let fullPath = val.path;
      if (!fullPath.startsWith('/') && dataContextPath) {
        fullPath = dataContextPath.endsWith('/') ? dataContextPath + fullPath : dataContextPath + '/' + fullPath;
      }
      const parts = fullPath.split('/').filter((p: string) => p !== '');
      let cur = (surfaceObj as any).dataModel;
      for (const p of parts) {
        if (cur == null) break;
        if (typeof cur.get === 'function') {
          cur = cur.get(p);
        } else if (Array.isArray(cur) && !isNaN(Number(p))) {
          cur = cur[Number(p)];
        } else {
          cur = cur[p];
        }
      }
      return cur !== undefined ? cur : val.path;
    }
    return JSON.stringify(val);
  }

  #handleA2uiAction(e: CustomEvent<any>) {
    console.log("APP COMPONENT RECEIVED A2UI ACTION", e);
    const detail = e.detail;
    if (!detail || !detail.action || !detail.action.name) {
      console.log("No action or name found in detail.");
      return;
    }
    const action = detail.action;

    const contextItems = action.context || [];
    const contextRecord: Record<string, any> = {};
    const surfaces = this.#processor.getSurfaces();

    // Find the surfaceId by looking at the event's composedPath
    let surfaceIdToUse: string | null = null;
    const path = e.composedPath();
    for (const node of path) {
      if ((node as any).tagName === 'A2UI-SURFACE' && (node as any).surfaceId) {
        surfaceIdToUse = (node as any).surfaceId;
        break;
      }
    }

    // Fallback to the first available surface if somehow no surface was found in the path
    if (!surfaceIdToUse) {
      surfaceIdToUse = Object.keys(Object.fromEntries(surfaces))[0];
    }

    const surfaceObj = surfaces.get(surfaceIdToUse);
    const dataContextPath = detail.dataContextPath || "";

    for (const item of contextItems) {
      contextRecord[item.key] = this.#resolveA2uiValue(item.value, surfaceObj, dataContextPath);
    }

    if (action.name === 'book_restaurant') {
      const restName = contextRecord.restaurantName || "restaurant";
      const userMessage = `Booking ${restName}...`;
      const backendMessage = `USER_WANTS_TO_BOOK: ${JSON.stringify(contextRecord)}`;
      this.#sendMessage(backendMessage, userMessage);
    } else if (action.name === 'submit_booking') {
      const userMessage = `Submitting booking...`;
      const backendMessage = `User submitted a booking: ${JSON.stringify(contextRecord)}`;
      this.#sendMessage(backendMessage, userMessage);
    } else {
      console.log("Unhandled A2UI Action:", action.name, contextRecord);
    }
  }
}
