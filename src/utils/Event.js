// src/utils/Event.js

export class Event {
  constructor() {
    this._handlers = [];
  }

  subscribe(handler) {
    this._handlers.push(handler);
  }

  unsubscribe(handler) {
    this._handlers = this._handlers.filter((h) => h !== handler);
  }

  invoke(...args) {
    this._handlers.forEach((handler) => handler(...args));
  }
}
