import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

export interface ChatMessageData {
  id: string;
  role: "user" | "assistant" | (string & {});
  /** Plain-text content of the message. Rendered with whitespace preserved. */
  content: string;
}

export interface FileAttachment {
  file: File;
  /** Object URL for image previews. */
  preview?: string;
}

export interface ChatCustomLayoutProps {
  /** Conversation history. */
  messages?: ChatMessageData[];
  /** Called when the user submits the input. */
  onSend?: (text: string, files: File[]) => void;
  /** True while a response is being generated (shows typing indicator). */
  isGenerating?: boolean;
  /** Disables the input (e.g. while a request is in flight). */
  disabled?: boolean;
  placeholder?: string;
  emptyTitle?: string;
  emptySubtitle?: string;
  /** Max height (px) the textarea can grow to before it scrolls internally. */
  maxInputHeight?: number;
  /** Optional avatar shown to the left of assistant messages. */
  assistantAvatar?: ReactNode;
  /** Optional custom renderer for each message. Defaults to built-in bubbles. */
  renderMessage?: (
    message: ChatMessageData,
    index: number,
    isLast: boolean,
  ) => ReactNode;
  className?: string;
}

/* ------------------------------------------------------------------ */
/* Inline icons                                                        */
/* ------------------------------------------------------------------ */

export function ChatSendIcon() {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.25"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 19V5" />
      <path d="m5 12 7-7 7 7" />
    </svg>
  );
}

export function ChatInputShell({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`flex items-end gap-2 rounded-3xl border-2 border-[#303030]/20 bg-[#F9EFE3] p-2 focus-within:border-[#303030] ${className}`}
    >
      {children}
    </div>
  );
}

function PlusIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.25"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5 12h14" />
      <path d="M12 5v14" />
    </svg>
  );
}

function CloseIcon() {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.25"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </svg>
  );
}

function TypingDots() {
  return (
    <div className="flex items-center gap-1.5 px-2 py-2" aria-label="Generating">
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          className="size-2 animate-bounce rounded-full bg-[#7482C4]"
          style={{ animationDelay: `${i * 150}ms` }}
        />
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Default message bubble                                               */
/* ------------------------------------------------------------------ */

function DefaultMessage({
  message,
  assistantAvatar,
}: {
  message: ChatMessageData;
  assistantAvatar?: ReactNode;
}) {
  const isUser = message.role === "user";

  return (
    <div
      className={`flex w-full items-end gap-2.5 ${
        isUser ? "justify-end" : "justify-start"
      }`}
    >
      {!isUser && assistantAvatar && (
        <div className="shrink-0">{assistantAvatar}</div>
      )}
      <div
        className={
          isUser
            ? "max-w-[80%] whitespace-pre-wrap rounded-2xl bg-[#303030] px-4 py-2.5 text-sm font-medium leading-relaxed text-[#F9EFE3]"
            : "max-w-[85%] whitespace-pre-wrap rounded-2xl bg-[#FBB04C]/25 px-4 py-2.5 text-sm font-medium leading-relaxed text-[#303030]"
        }
      >
        {message.content}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Component                                                            */
/* ------------------------------------------------------------------ */

export function ChatCustomLayout({
  messages = [],
  onSend,
  isGenerating = false,
  disabled = false,
  placeholder = "Message...",
  emptyTitle = "How can I help?",
  emptySubtitle = "Ask me anything.",
  maxInputHeight = 200,
  assistantAvatar,
  renderMessage,
  className = "",
}: ChatCustomLayoutProps) {
  const [input, setInput] = useState("");
  const [files, setFiles] = useState<FileAttachment[]>([]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const previousLengthRef = useRef(0);
  const isNearBottomRef = useRef(true);

  /* ------------------------- Auto-scroll ------------------------- */

  function handleScroll() {
    const el = scrollRef.current;
    if (!el) return;
    isNearBottomRef.current =
      el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  }

  const lastMessage = messages[messages.length - 1];

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    const isNewUserMessage =
      messages.length > previousLengthRef.current &&
      lastMessage?.role === "user";

    previousLengthRef.current = messages.length;

    if (isNewUserMessage || isNearBottomRef.current) {
      el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    }
  }, [messages, lastMessage?.content, lastMessage?.role, isGenerating]);

  /* --------------------- Textarea auto-resize -------------------- */

  useEffect(() => {
    const textarea = textareaRef.current;
    if (textarea && !input) {
      textarea.style.height = "auto";
    }
  }, [input]);

  function resizeTextarea(textarea: HTMLTextAreaElement) {
    textarea.style.height = "auto";
    textarea.style.height = `${Math.min(textarea.scrollHeight, maxInputHeight)}px`;
  }

  /* ------------------------- File handling ----------------------- */

  const addFiles = useCallback((incoming: File[]) => {
    const attachments: FileAttachment[] = incoming.map((file) => {
      const attachment: FileAttachment = { file };
      if (file.type.startsWith("image/")) {
        attachment.preview = URL.createObjectURL(file);
      }
      return attachment;
    });
    setFiles((prev) => [...prev, ...attachments]);
  }, []);

  function removeFile(index: number) {
    setFiles((prev) => {
      const updated = [...prev];
      const [removed] = updated.splice(index, 1);
      if (removed?.preview) URL.revokeObjectURL(removed.preview);
      return updated;
    });
  }

  function handlePaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    const items = e.clipboardData?.items;
    if (!items) return;

    const imageFiles: File[] = [];
    for (const item of items) {
      if (item.kind === "file" && item.type.startsWith("image/")) {
        const file = item.getAsFile();
        if (file) imageFiles.push(file);
      }
    }

    if (imageFiles.length > 0) {
      e.preventDefault();
      addFiles(imageFiles);
    }
  }

  function handleFileSelect(e: ChangeEvent<HTMLInputElement>) {
    const selected = e.target.files;
    if (!selected || selected.length === 0) return;
    addFiles(Array.from(selected));
    e.target.value = "";
  }

  /* ---------------------------- Submit --------------------------- */

  const canSubmit =
    (input.trim().length > 0 || files.length > 0) &&
    !disabled &&
    !isGenerating;

  function handleSubmit(e?: FormEvent) {
    e?.preventDefault();
    if (!canSubmit) return;

    const text = input.trim();
    const outgoingFiles = files.map((a) => a.file);

    for (const attachment of files) {
      if (attachment.preview) URL.revokeObjectURL(attachment.preview);
    }

    setInput("");
    setFiles([]);
    onSend?.(text, outgoingFiles);
  }

  function handleKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key !== "Enter" || e.shiftKey) return;
    e.preventDefault();
    handleSubmit();
  }

  function handleChange(e: ChangeEvent<HTMLTextAreaElement>) {
    setInput(e.target.value);
    resizeTextarea(e.target);
  }

  /* ---------------------------- Render --------------------------- */

  return (
    <div
      className={`relative flex h-full w-full select-text flex-col overflow-hidden bg-[#F9EFE3] text-[#303030] ${className}`}
    >
      {/* Scrollable message area */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className="flex-1 overflow-y-auto"
      >
        <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col px-4 pt-6">
          <div className="flex flex-1 flex-col gap-4 pb-6">
            {messages.length === 0 ? (
              <div className="flex flex-1 items-center justify-center">
                <div className="text-center">
                  <h1 className="text-2xl font-extrabold text-[#303030]">
                    {emptyTitle}
                  </h1>
                  <p className="mt-2 text-sm font-medium text-[#303030]/70">
                    {emptySubtitle}
                  </p>
                </div>
              </div>
            ) : (
              <>
                {messages.map((message, index) =>
                  renderMessage ? (
                    <div key={message.id}>
                      {renderMessage(
                        message,
                        index,
                        index === messages.length - 1,
                      )}
                    </div>
                  ) : (
                    <DefaultMessage
                      key={message.id}
                      message={message}
                      assistantAvatar={assistantAvatar}
                    />
                  ),
                )}
                {isGenerating && (
                  <div className="flex items-end gap-2.5">
                    {assistantAvatar && (
                      <div className="shrink-0">{assistantAvatar}</div>
                    )}
                    <TypingDots />
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {/* Sticky input docked at the bottom */}
      <div className="sticky bottom-0 bg-[#F9EFE3] px-4 pb-2 pt-2">
        <div className="mx-auto w-full max-w-3xl">
          {/* File previews */}
          {files.length > 0 && (
            <div className="mb-2 flex flex-wrap gap-2 px-1">
              {files.map((attachment, index) => (
                <div
                  key={index}
                  className="group relative flex items-center gap-2 rounded-xl border-2 border-[#303030]/15 bg-[#303030]/5 px-3 py-2"
                >
                  {attachment.preview ? (
                    <img
                      src={attachment.preview}
                      alt={attachment.file.name}
                      className="size-10 rounded-lg object-cover"
                    />
                  ) : (
                    <div className="flex size-10 items-center justify-center rounded-lg bg-[#7482C4]/25 text-xs font-bold text-[#303030]">
                      {attachment.file.name.split(".").pop()?.toUpperCase() ??
                        "FILE"}
                    </div>
                  )}

                  <span className="max-w-[120px] truncate text-xs font-semibold text-[#303030]/80">
                    {attachment.file.name}
                  </span>

                  <button
                    type="button"
                    onClick={() => removeFile(index)}
                    className="flex size-5 cursor-pointer items-center justify-center rounded-full bg-[#303030]/10 text-[#303030] transition-colors hover:bg-[#FF8B7B]"
                    aria-label={`Remove ${attachment.file.name}`}
                  >
                    <CloseIcon />
                  </button>
                </div>
              ))}
            </div>
          )}

          <ChatInputShell>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={disabled || isGenerating}
              className="flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-full text-[#303030]/70 transition-colors hover:bg-[#FBB04C]/30 hover:text-[#303030] disabled:cursor-not-allowed disabled:opacity-30"
              aria-label="Attach file"
            >
              <PlusIcon />
            </button>

            <input
              ref={fileInputRef}
              type="file"
              multiple
              onChange={handleFileSelect}
              className="hidden"
            />

            <textarea
              ref={textareaRef}
              value={input}
              onChange={handleChange}
              onKeyDown={handleKeyDown}
              onPaste={handlePaste}
              rows={1}
              placeholder={placeholder}
              disabled={disabled}
              className="max-h-[200px] min-h-10 flex-1 resize-none bg-transparent px-3 py-2 text-base font-medium text-[#303030] outline-none placeholder:text-[#303030]/45 disabled:opacity-50"
              style={{ maxHeight: maxInputHeight }}
            />

            <button
              type="button"
              onClick={handleSubmit}
              disabled={!canSubmit}
              className="flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-full bg-[#303030] text-[#F9EFE3] transition-transform duration-150 hover:scale-105 disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:scale-100"
              aria-label="Send message"
            >
              <ChatSendIcon />
            </button>
          </ChatInputShell>
        </div>
      </div>
    </div>
  );
}

export default ChatCustomLayout;
