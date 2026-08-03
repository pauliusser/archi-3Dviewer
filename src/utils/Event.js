// src/utils/Event.js

export class Event {
  constructor() {
    this._handlers = [];
  }

  // += in C#  →  subscribe
  subscribe(handler) {
    this._handlers.push(handler);
  }

  // -= in C#  →  unsubscribe
  unsubscribe(handler) {
    this._handlers = this._handlers.filter((h) => h !== handler);
  }

  // Invoke the event – calls all registered handlers
  invoke(...args) {
    this._handlers.forEach((handler) => handler(...args));
  }
}
