"use strict";

const SELF = "You";
const listPage = document.querySelector("#list-page");
const conversationPage = document.querySelector("#conversation-page");
const contactPage = document.querySelector("#contact-page");
const listElement = document.querySelector("#conversation-list");
const searchInput = document.querySelector("#search-input");
const messagesElement = document.querySelector("#messages");
const input = document.querySelector("#message-input");
const sendButton = document.querySelector("#send-button");
const sampleButton = document.querySelector("#sample-button");
const errorElement = document.querySelector("#error");
const appStatus = document.querySelector("#app-status");
const offlineDetail = document.querySelector("#offline-detail");
const scrollButton = document.querySelector("#scroll-bottom");
const aboutDialog = document.querySelector("#about-dialog");
const resetDialog = document.querySelector("#reset-dialog");
const noticeDialog = document.querySelector("#notice-dialog");
const installButton = document.querySelector("#install");
let messages = [];
let starterHistory = [];
let starterConversations = [];
let conversations = [];
let activeId = null;
let listScrollTop = 0;
const drafts = new Map();
let initialized = false;
let storageBlocked = false;
let installPrompt = null;
let offlineReady = false;
let sampleIndex = 0;
let storageKey = null;
let previousStorageKey = null;

function showError(message, error) {
  errorElement.textContent = message;
  errorElement.hidden = false;
  console.error(message, error);
}

function isMessage(message) {
  return message !== null && typeof message === "object" &&
    typeof message.id === "string" && message.id.length > 0 &&
    typeof message.sender === "string" && message.sender.trim().length > 0 &&
    typeof message.content === "string" && message.content.trim().length > 0 &&
    typeof message.datetime === "string" &&
    !Number.isNaN(Date.parse(message.datetime)) &&
    ["incoming", "outgoing"].includes(message.direction) && typeof message.simulated === "boolean";
}

function isHistory(value) {
  return Array.isArray(value) && value.every(isMessage) &&
    new Set(value.map((message) => message.id)).size === value.length;
}

function isConversation(value) {
  return value !== null && typeof value === "object" &&
    typeof value.id === "string" && value.id.length > 0 &&
    typeof value.sender === "string" && value.sender.trim().length > 0 &&
    ["default", "initial"].includes(value.avatarType) &&
    typeof value.avatarInitial === "string" && value.avatarInitial.length <= 2 &&
    (value.avatarType === "default" ? value.avatarInitial === "" : value.avatarInitial.length > 0) &&
    typeof value.avatarColor === "string" && /^#[0-9a-f]{6}$/i.test(value.avatarColor) &&
    typeof value.lastMessage === "string" &&
    typeof value.timestamp === "string" && !Number.isNaN(Date.parse(value.timestamp)) &&
    Number.isSafeInteger(value.unreadCount) && value.unreadCount >= 0 && isHistory(value.messages);
}

function isConversationList(value) {
  return Array.isArray(value) && value.every(isConversation) &&
    new Set(value.map((conversation) => conversation.id)).size === value.length;
}

function displayContent(message) {
  return message.content;
}

function displayPreview(conversation) {
  return conversation.lastMessage;
}

function withHistory(conversation, history) {
  const sortedHistory = [...history].sort((a, b) => Date.parse(a.datetime) - Date.parse(b.datetime));
  const latest = sortedHistory.at(-1);
  return {
    ...conversation,
    messages: sortedHistory,
    lastMessage: latest ? latest.content : "",
    timestamp: latest ? latest.datetime : conversation.timestamp
  };
}

function migrateManualCorrection(conversation) {
  const starter = starterConversations.find((item) => item.id === conversation.id);
  const corrected = starter?.messages.find((message) => message.id === "manual-38656-20261202-1604");
  if (!corrected) return conversation;
  const removed = conversation.messages.find((message) => message.id === "manual-38656-20261203-1708");
  const history = conversation.messages
    .filter((message) => message.id !== "manual-38656-20261203-1708")
    .map((message) => message.id === corrected.id ? { ...corrected, read: message.read } : message);
  return {
    ...withHistory(conversation, history),
    unreadCount: Math.max(0, conversation.unreadCount -
      (removed?.direction === "incoming" && removed.read === false ? 1 : 0))
  };
}

function loadConversations() {
  try {
    let saved = localStorage.getItem(storageKey);
    let migrating = false;
    if (saved === null) {
      saved = localStorage.getItem(previousStorageKey);
      migrating = saved !== null;
    }
    if (saved !== null) {
      const parsed = JSON.parse(saved);
      if (!isConversationList(parsed)) throw new Error("Invalid saved conversation list format.");
      let changed = migrating;
      const next = parsed.map((savedConversation) => {
        const conversation = migrating ? migrateManualCorrection(savedConversation) : savedConversation;
        const starter = starterConversations.find((item) => item.id === conversation.id);
        if (!starter) return conversation;
        const savedIds = new Set(conversation.messages.map((message) => message.id));
        const additions = starter.messages.filter((message) => !savedIds.has(message.id));
        if (!additions.length) return conversation;
        changed = true;
        return {
          ...withHistory(conversation, [...conversation.messages, ...additions]),
          unreadCount: conversation.unreadCount +
            additions.filter((message) => message.direction === "incoming" && message.read === false).length
        };
      });
      const savedIds = new Set(parsed.map((conversation) => conversation.id));
      for (const starter of starterConversations) {
        if (!savedIds.has(starter.id)) {
          next.push(structuredClone(starter));
          changed = true;
        }
      }
      if (!changed) return parsed;
      if (!saveConversations(next)) {
        storageBlocked = true;
        return parsed;
      }
      return next;
    }
    return structuredClone(starterConversations);
  } catch (error) {
    storageBlocked = true;
    showError("Saved conversations could not be loaded. Editing is paused to protect your data. Your saved data has not been changed.", error);
    return [];
  }
}

function saveConversations(nextConversations) {
  if (storageBlocked) return false;
  try {
    localStorage.setItem(storageKey, JSON.stringify(nextConversations));
    errorElement.hidden = true;
    return true;
  } catch (error) {
    showError("Messages could not be saved. Check browser storage permissions or free some space, then try again. Your change has not been applied.", error);
    return false;
  }
}

function activeConversation() {
  return conversations.find((conversation) => conversation.id === activeId);
}

function updateConversation(updated) {
  const next = conversations.map((conversation) => conversation.id === updated.id ? updated : conversation);
  if (!saveConversations(next)) return false;
  conversations = next;
  return true;
}

function makeAvatar(conversation, className = "avatar") {
  const element = document.createElement("span");
  element.className = className;
  element.style.backgroundColor = conversation.avatarColor;
  element.setAttribute("aria-hidden", "true");
  if (conversation.avatarType === "initial") {
    element.textContent = conversation.avatarInitial;
  } else {
    const icon = document.querySelector("#default-avatar").content.cloneNode(true);
    element.append(icon);
  }
  return element;
}

function formatListDate(timestamp, now = new Date()) {
  const date = new Date(timestamp);
  const day = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const dayDifference = (today - day) / 86400000;
  if (dayDifference === 0) {
    return new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", hour12: true }).format(date);
  }
  if (dayDifference > 0 && dayDifference < 7) {
    return new Intl.DateTimeFormat("en-US", { weekday: "short" }).format(date);
  }
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(date);
}

function renderList() {
  const scroll = listElement.scrollTop;
  listElement.replaceChildren();
  const query = searchInput.value.trim().toLocaleLowerCase();
  const results = [...conversations].sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
    .filter((conversation) => `${conversation.sender} ${displayPreview(conversation)}`.toLocaleLowerCase().includes(query));
  for (const conversation of results) {
    const previewText = displayPreview(conversation);
    const row = document.createElement("button");
    row.type = "button";
    row.className = "conversation-row";
    row.setAttribute("aria-label", `${conversation.sender}, ${previewText || "No messages"}${conversation.unreadCount ? `, ${conversation.unreadCount} unread` : ""}`);
    const text = document.createElement("span");
    text.className = "row-text";
    const top = document.createElement("span");
    top.className = "row-top";
    const name = document.createElement("span");
    name.className = `row-name${conversation.unreadCount ? " row-unread" : ""}`;
    name.textContent = conversation.sender;
    const time = document.createElement("time");
    time.className = "row-time";
    time.dateTime = conversation.timestamp;
    time.textContent = formatListDate(conversation.timestamp);
    top.append(name, time);
    const bottom = document.createElement("span");
    bottom.className = "row-bottom";
    const preview = document.createElement("span");
    preview.className = `row-preview${conversation.unreadCount ? " row-unread" : ""}`;
    preview.textContent = previewText || "No messages yet";
    bottom.append(preview);
    if (conversation.unreadCount) {
      const unread = document.createElement("span");
      unread.className = "unread-count";
      unread.textContent = conversation.unreadCount > 99 ? "99+" : String(conversation.unreadCount);
      bottom.append(unread);
    }
    text.append(top, bottom);
    row.append(makeAvatar(conversation, "avatar list-avatar"), text);
    row.addEventListener("click", () => openConversation(conversation.id));
    listElement.append(row);
  }
  if (!results.length) {
    const empty = document.createElement("p");
    empty.className = "empty-list";
    empty.textContent = query ? "No matching conversations." : "No conversations yet.";
    listElement.append(empty);
  }
  listElement.scrollTop = scroll;
}

function showList() {
  if (activeId !== null) drafts.set(activeId, input.value);
  activeId = null;
  conversationPage.hidden = true;
  contactPage.hidden = true;
  listPage.hidden = false;
  renderList();
  listElement.scrollTop = listScrollTop;
  document.title = "SMS";
}

function showConversation(id, restoreScroll = false) {
  const conversation = conversations.find((item) => item.id === id);
  if (!conversation) {
    history.replaceState({ page: "list" }, "");
    showList();
    return;
  }
  if (activeId !== null && activeId !== id) drafts.set(activeId, input.value);
  if (!listPage.hidden) listScrollTop = listElement.scrollTop;
  activeId = id;
  if (conversation.unreadCount && !storageBlocked) {
    updateConversation({ ...conversation, unreadCount: 0 });
  }
  const selected = activeConversation();
  messages = selected.messages;
  const starter = starterConversations.find((item) => item.id === id);
  starterHistory = starter ? starter.messages : [];
  sampleIndex = 0;
  input.value = drafts.get(id) || "";
  document.querySelector("#contact-name").textContent = selected.sender;
  document.querySelector("#contact-avatar").replaceChildren(...makeAvatar(selected).childNodes);
  document.querySelector("#contact-avatar").style.backgroundColor = selected.avatarColor;
  listPage.hidden = true;
  contactPage.hidden = true;
  conversationPage.hidden = false;
  document.title = `${selected.sender} · SMS`;
  renderMessages();
  updateInput();
  if (restoreScroll && Number.isFinite(history.state?.chatScrollTop)) {
    messagesElement.scrollTop = history.state.chatScrollTop;
    updateScrollButton();
  }
}

function openConversation(id) {
  if (!conversations.some((conversation) => conversation.id === id)) return;
  history.pushState({ page: "conversation", id }, "");
  showConversation(id);
}

function showContactDetails(id) {
  if (activeId !== id) showConversation(id);
  const conversation = activeConversation();
  if (!conversation || conversation.id !== id) return;
  drafts.set(id, input.value);
  document.querySelector("#details-name").textContent = conversation.sender;
  document.querySelector("#details-avatar").replaceChildren(makeAvatar(conversation, "avatar details-avatar"));
  document.querySelector("#participant-name").textContent = conversation.sender;
  document.querySelector("#participant-avatar").replaceChildren(makeAvatar(conversation));
  listPage.hidden = true;
  conversationPage.hidden = true;
  contactPage.hidden = false;
  document.querySelector("#details-content").scrollTop = 0;
  document.title = `${conversation.sender} · Contact details`;
  document.querySelector("#details-name").focus({ preventScroll: true });
}

function openContactDetails() {
  if (!activeConversation() || conversationPage.hidden) return;
  const state = { page: "conversation", id: activeId, chatScrollTop: messagesElement.scrollTop };
  history.replaceState(state, "");
  history.pushState({ ...state, page: "contact" }, "");
  showContactDetails(activeId);
}

function previewContactAction(action) {
  const conversation = activeConversation();
  if (!conversation) return;
  const descriptions = {
    "Call": "No phone call is placed and no dialer is opened.",
    "Add contact": "Android contacts are not accessed or modified.",
    "Search": `This conversation contains ${conversation.messages.length} messages. No external search is performed.`,
    "Videos, links, & more": "No attachments are downloaded and no links are opened.",
    "Chat theme": "The current theme is unchanged.",
    "Snooze chat": "No system notification settings are changed.",
    "Notifications": "No notification permission is requested.",
    "Archive": "The conversation stays in your list.",
    "Block & report spam": "No sender is blocked and no report is sent.",
    "Create group": "No participants are contacted and no group messages are sent."
  };
  showNotice(`${action} · ${conversation.sender}`, `Simulation only. ${descriptions[action]}`);
}

document.querySelector("#contact-avatar").addEventListener("click", openContactDetails);
document.querySelector("#contact-name").addEventListener("click", openContactDetails);
document.querySelector("#details-back-button").addEventListener("click", () => history.back());
document.querySelectorAll("[data-contact-action]").forEach((button) => {
  button.addEventListener("click", () => previewContactAction(button.dataset.contactAction));
});

function updateScrollButton() {
  scrollButton.hidden = messagesElement.scrollHeight - messagesElement.clientHeight - messagesElement.scrollTop < 80;
}

function scrollToLatest(smooth = false) {
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  messagesElement.scrollTo({
    top: messagesElement.scrollHeight,
    behavior: smooth && !reduceMotion ? "smooth" : "instant"
  });
  updateScrollButton();
}

function createMessage(message) {
  const article = document.createElement("article");
  article.className = `message ${message.direction}`;
  article.dataset.id = message.id;
  article.setAttribute("aria-label", `${message.direction === "incoming" ? message.sender : "You"}, ${message.direction} message`);
  const bubble = document.createElement("div");
  bubble.className = "bubble";
  const content = document.createElement("p");
  content.className = "message-content";
  content.textContent = displayContent(message);
  const meta = document.createElement("div");
  meta.className = "message-meta";
  const time = document.createElement("time");
  time.dateTime = message.datetime;
  time.textContent = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(new Date(message.datetime));
  if (message.datePlaceholder) meta.append("Example time \u00b7 ");
  meta.append(time);
  bubble.append(content, meta);
  article.append(bubble);
  return article;
}

function appendMessage(message, previous) {
  const date = new Date(message.datetime);
  const previousDate = previous ? new Date(previous.datetime) : null;
  if (!previousDate || previousDate.toDateString() !== date.toDateString() ||
      Math.abs(date - previousDate) >= 5 * 60 * 1000) {
    const divider = document.createElement("time");
    divider.className = "date-divider";
    divider.dateTime = message.datetime;
    divider.textContent = new Intl.DateTimeFormat(undefined, {
      weekday: "long", month: "short", day: "numeric", year: "numeric",
      hour: "numeric", minute: "2-digit"
    }).format(date) + (message.datePlaceholder ? " \u00b7 example date" : "");
    messagesElement.append(divider);
  }
  messagesElement.append(createMessage(message));
}

function renderMessages() {
  messagesElement.replaceChildren();
  messages.forEach((message, index) => appendMessage(message, messages[index - 1]));
  scrollToLatest();
}

function addMessage(direction, content) {
  const conversation = activeConversation();
  if (!conversation) return false;
  const message = {
    id: crypto.randomUUID(),
    sender: direction === "incoming" ? conversation.sender : SELF,
    content,
    datetime: new Date().toISOString(),
    direction,
    simulated: true
  };
  const updated = withHistory(conversation, [...messages, message]);
  if (!updateConversation(updated)) return false;
  messages = updated.messages;
  renderMessages();
  scrollToLatest(true);
  return true;
}

function updateInput() {
  const hasText = input.value.trim().length > 0;
  const disabled = !initialized || storageBlocked;
  input.disabled = disabled;
  sampleButton.disabled = disabled;
  document.querySelector("#emoji-button").disabled = disabled;
  document.querySelector("#image-button").disabled = disabled;
  sendButton.disabled = disabled;
  sendButton.type = hasText ? "submit" : "button";
  sendButton.setAttribute("aria-label", hasText ? "Save message" : "Add a voice placeholder");
  document.querySelector("#wave-icon").toggleAttribute("hidden", hasText);
  document.querySelector("#send-icon").toggleAttribute("hidden", !hasText);
  const wasAtBottom = scrollButton.hidden;
  input.style.height = "44px";
  input.style.height = `${Math.min(input.scrollHeight, 116)}px`;
  if (wasAtBottom) scrollToLatest();
}

function insertText(text) {
  const length = input.value.length - (input.selectionEnd - input.selectionStart) + text.length;
  if (length > input.maxLength) {
    appStatus.textContent = "The message is full. Remove some text before inserting more.";
    return;
  }
  input.setRangeText(text, input.selectionStart, input.selectionEnd, "end");
  input.focus();
  updateInput();
}

function showNotice(title, text, voice = false) {
  document.querySelector("#notice-title").textContent = title;
  document.querySelector("#notice-text").textContent = text;
  document.querySelector("#voice-button").hidden = !voice;
  noticeDialog.showModal();
}

document.querySelector("#message-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const text = input.value.trim();
  if (!text || !initialized || storageBlocked) return;
  if (addMessage("outgoing", text)) {
    input.value = "";
    updateInput();
    input.focus();
  }
});
input.addEventListener("input", updateInput);
input.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    if (input.value.trim()) document.querySelector("#message-form").requestSubmit();
  }
});
sampleButton.addEventListener("click", () => {
  const incoming = starterHistory.filter((message) => message.direction === "incoming");
  const content = incoming.length ? displayContent(incoming[sampleIndex % incoming.length]) : "This is a fictional local test message.";
  if (addMessage("incoming", content)) sampleIndex += 1;
});
document.querySelector("#emoji-button").addEventListener("click", () => insertText("\u{1f642}"));
document.querySelector("#image-button").addEventListener("click", () => {
  insertText("[Image placeholder: a mountain landscape. No file was uploaded.]");
});
sendButton.addEventListener("click", () => {
  if (sendButton.type !== "button") return;
  showNotice("Voice placeholder", "This adds an audio placeholder. No microphone is accessed, no sound is recorded, and nothing is sent to a phone.", true);
});
document.querySelector("#voice-button").addEventListener("click", () => {
  addMessage("outgoing", "[Voice placeholder: 0:08]\nNo recording was made.");
  noticeDialog.close();
});
document.querySelector("#back-button").addEventListener("click", () => {
  history.back();
});
document.querySelector("#phone-button").addEventListener("click", () => {
  showNotice("No real calls", "This app cannot place calls, open a dialer, or access your phone.");
});
document.querySelector("#profile-button").addEventListener("click", () => aboutDialog.showModal());
document.querySelector("#search-button").addEventListener("click", () => {
  const searchArea = document.querySelector("#search-area");
  searchArea.hidden = !searchArea.hidden;
  document.querySelector("#search-button").setAttribute("aria-expanded", String(!searchArea.hidden));
  if (!searchArea.hidden) searchInput.focus();
  else {
    searchInput.value = "";
    renderList();
  }
});
searchInput.addEventListener("input", renderList);
document.querySelector("#new-conversation-button").addEventListener("click", () => {
  if (!initialized) {
    showError("Conversations are still loading. Try again after the app has loaded.", new Error("Conversation data is not ready."));
    return;
  }
  if (storageBlocked) {
    showError("A new conversation cannot be created while saved data is unavailable.", new Error("Storage is blocked."));
    return;
  }
  document.querySelector("#new-conversation-dialog").showModal();
});
document.querySelector("#cancel-new-conversation").addEventListener("click", () => {
  document.querySelector("#new-conversation-dialog").close();
});
document.querySelector("#new-contact").addEventListener("input", (event) => {
  event.target.setCustomValidity("");
});
document.querySelector("#new-conversation-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const contact = document.querySelector("#new-contact");
  const sender = contact.value.trim();
  if (!sender) {
    contact.setCustomValidity("Enter a name or number.");
    contact.reportValidity();
    return;
  }
  if (storageBlocked) return;
  const conversation = {
    id: crypto.randomUUID(),
    sender,
    avatarType: /^\d+$/.test(sender) ? "default" : "initial",
    avatarColor: "#625e79",
    avatarInitial: /^\d+$/.test(sender) ? "" : Array.from(sender)[0].toLocaleUpperCase(),
    lastMessage: "",
    timestamp: new Date().toISOString(),
    unreadCount: 0,
    messages: []
  };
  const next = [...conversations, conversation];
  if (!saveConversations(next)) {
    document.querySelector("#new-conversation-dialog").close();
    return;
  }
  conversations = next;
  contact.value = "";
  document.querySelector("#new-conversation-dialog").close();
  openConversation(conversation.id);
});
window.addEventListener("popstate", (event) => {
  if (!initialized) return;
  if (event.state?.page === "contact") showContactDetails(event.state.id);
  else if (event.state?.page === "conversation") showConversation(event.state.id, true);
  else showList();
});

messagesElement.addEventListener("scroll", updateScrollButton, { passive: true });
scrollButton.addEventListener("click", () => scrollToLatest(true));
new ResizeObserver(updateScrollButton).observe(messagesElement);

document.querySelector("#menu-button").addEventListener("click", () => aboutDialog.showModal());
document.querySelector("#reset-button").addEventListener("click", () => {
  if (activeId === null) {
    aboutDialog.close();
    showNotice("Choose a conversation", "Open a conversation before resetting its history.");
    return;
  }
  aboutDialog.close();
  resetDialog.showModal();
});
document.querySelector("#confirm-reset").addEventListener("click", () => {
  if (!initialized) {
    resetDialog.close();
    showError("Test history is not available. Reload the page before resetting; your saved data has not been changed.", new Error("Starter history has not loaded."));
    return;
  }
  const nextMessages = structuredClone(starterHistory);
  const conversation = activeConversation();
  if (!conversation || !updateConversation(withHistory(conversation, nextMessages))) {
    resetDialog.close();
    return;
  }
  messages = nextMessages;
  input.value = "";
  drafts.delete(activeId);
  sampleIndex = 0;
  renderMessages();
  updateInput();
  resetDialog.close();
  appStatus.textContent = "The starter conversation has been restored.";
});

function updateOfflineStatus() {
  if (offlineReady) {
    offlineDetail.textContent = navigator.onLine ?
      "Offline support is available. You can install from your browser menu when offered." :
      "You are offline. The conversation remains available on this device.";
  } else {
    offlineDetail.textContent = "Preparing offline support. Load this app online once before using it offline.";
  }
}
window.addEventListener("online", updateOfflineStatus);
window.addEventListener("offline", updateOfflineStatus);
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  installPrompt = event;
  installButton.hidden = false;
});
installButton.addEventListener("click", async () => {
  if (!installPrompt) return;
  const prompt = installPrompt;
  installPrompt = null;
  installButton.hidden = true;
  try {
    await prompt.prompt();
    await prompt.userChoice;
  } catch (error) {
    aboutDialog.close();
    showError("The install prompt could not be opened. Try Install app from your browser menu.", error);
  }
});
window.addEventListener("appinstalled", () => {
  installPrompt = null;
  installButton.hidden = true;
});

async function initialize() {
  try {
    const backupResponse = await fetch("./messages.json");
    if (!backupResponse.ok) throw new Error(`Backup history returned HTTP ${backupResponse.status}.`);
    const backup = await backupResponse.json();
    if (!backup || !backup.source || !/^[0-9a-f]{64}$/.test(backup.source.sha256) ||
        !isConversationList(backup.conversations) ||
        backup.source.conversationCount !== backup.conversations.length ||
        backup.source.messageCount !== backup.conversations.reduce((count, item) => count + item.messages.length, 0)) {
      throw new Error("Invalid imported backup data.");
    }
    let response;
    try {
      response = await fetch("./conversations.json");
    } catch (error) {
      console.warn("Conversation list file could not be reached; using the included history.", error);
    }
    let data;
    if (!response || response.status === 404) {
      console.warn("Conversation list file is unavailable; using the included history.");
      const notice = document.querySelector("#data-notice");
      notice.textContent = "Using the included conversation data. Update the app files to enable the latest list.";
      notice.hidden = false;
      data = backup.conversations;
    } else {
      if (!response.ok) throw new Error(`Conversation data returned HTTP ${response.status}.`);
      data = await response.json();
    }
    if (!isConversationList(data) || JSON.stringify(data) !== JSON.stringify(backup.conversations)) {
      throw new Error("Conversation data does not match the imported backup. Regenerate both JSON files from the same XML.");
    }
    starterConversations = data;
    previousStorageKey = `sms-audit-lab.backup.${backup.source.sha256}`;
    storageKey = `${previousStorageKey}.correction-1`;
  } catch (error) {
    showError("Conversation data could not be loaded. Reload to retry. Your saved conversations have not been changed.", error);
    return;
  }
  conversations = loadConversations();
  initialized = true;
  if (["conversation", "contact"].includes(history.state?.page) && conversations.some((item) => item.id === history.state.id)) {
    if (history.state.page === "contact") showContactDetails(history.state.id);
    else showConversation(history.state.id, true);
  } else {
    history.replaceState({ page: "list" }, "");
    showList();
  }
}

initialize();
if ("serviceWorker" in navigator && window.isSecureContext) {
  navigator.serviceWorker.register("./sw.js").then(() => navigator.serviceWorker.ready).then(() => {
    offlineReady = true;
    updateOfflineStatus();
  }).catch((error) => {
    offlineDetail.textContent = "Offline setup failed. Reload while online to retry.";
    showError("Offline support could not start. Keep this page online and reload to retry.", error);
  });
} else if (!window.isSecureContext) {
  offlineDetail.textContent = "Offline support is unavailable in this browser.";
  showError("Offline support requires HTTPS or localhost. Conversations remain available while connected.", new Error("Service workers require a secure context."));
} else {
  offlineDetail.textContent = "Offline support is unavailable in this browser.";
  showError("This browser does not support offline mode. Conversations remain available while connected.", new Error("Service workers are unavailable."));
}
