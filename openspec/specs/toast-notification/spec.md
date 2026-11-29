# Toast Notification

## Purpose

Unified notification system providing both in-app toast notifications and browser system notifications via a shared composable, with automatic channel selection and graceful fallback.

## Requirements

### Requirement: Notification composable API

The system SHALL provide a `useNotification()` composable returning `notify(options: NotifyOptions): string`, `dismiss(id: string): void`, `requestPermission(): Promise<NotificationPermission>`, and a reactive `permissionState: Ref<NotificationPermission | 'unsupported'>`. The notification ID SHALL apply only to in-app toasts; system notifications are fire-and-forget, so `dismiss()` SHALL have no effect on them.

#### Scenario: Composable exposes documented members and option defaults
- **WHEN** code obtains `const { notify, dismiss, requestPermission, permissionState } = useNotification()` and calls `notify({ title: 'Hello' })`
- **THEN** `notify` SHALL return a string ID, `dismiss` and `requestPermission` SHALL be callable, and `permissionState` SHALL be a reactive ref of type `Ref<NotificationPermission | 'unsupported'>`
- **AND** `NotifyOptions`'s `title` SHALL be a required string, `body` SHALL be an optional string, `level` SHALL be one of `'info' | 'success' | 'warning' | 'error'` (default `'info'`), `position` SHALL be one of `'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'top-center' | 'bottom-center'` (default `'top-right'`), `channel` SHALL be one of `'in-app' | 'system' | 'auto'` (default `'auto'`), and `duration` SHALL default to 5000 ms for info/success and 8000 ms for warning/error, with `0` meaning persistent
- **AND** the type SHALL be written with the literal members `title: string`, `body?: string`, `level?: 'info' | 'success' | 'warning' | 'error'`, `position?: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'top-center' | 'bottom-center'`, and `duration?: number`
- **AND** the optional `body/description` text SHALL be surfaced to the user, and `permissionState` SHALL accept the `denied/unsupported` outcomes alongside the granted and default states

#### Scenario: Display an info toast notification
- **WHEN** code calls `notify({ title: 'Hello' })`
- **THEN** an info-level toast SHALL appear in the top-right position and auto-dismiss after 5000ms

#### Scenario: Display an error toast with custom position
- **WHEN** code calls `notify({ title: 'Error', level: 'error', position: 'bottom-center' })`
- **THEN** an error-level toast SHALL appear at bottom-center and auto-dismiss after 8000ms

#### Scenario: System notification when permitted
- **WHEN** code calls `notify({ title: 'Done', channel: 'system' })` and Notification permission is 'granted'
- **THEN** a browser system notification SHALL be displayed with title 'Done'

#### Scenario: System channel silently drops when denied
- **WHEN** code calls `notify({ title: 'Done', channel: 'system' })` and Notification permission is 'denied'
- **THEN** no notification SHALL be displayed (no fallback to in-app)

#### Scenario: In-app channel always shows a toast
- **WHEN** code calls `notify({ title: 'Done', channel: 'in-app' })` and Notification permission is 'granted'
- **THEN** an in-app toast SHALL be displayed and no system notification SHALL be emitted

#### Scenario: System channel silently drops when unsupported
- **WHEN** code calls `notify({ title: 'Done', channel: 'system' })` and the browser does not support the Notification API
- **THEN** no notification SHALL be displayed and no error SHALL be thrown

#### Scenario: Auto channel falls back to in-app when system denied
- **WHEN** code calls `notify({ title: 'Done', channel: 'auto' })` and Notification permission is 'denied'
- **THEN** an in-app toast SHALL be displayed instead

#### Scenario: Auto channel falls back when Notification API unsupported
- **WHEN** code calls `notify({ title: 'Done', channel: 'auto' })` and the browser does not support the Notification API
- **THEN** an in-app toast SHALL be displayed instead and `permissionState` SHALL be `'unsupported'`

#### Scenario: Auto channel with default permission while page hidden
- **WHEN** code calls `notify({ title: 'Done', channel: 'auto' })` and permission is `'default'` and `document.visibilityState` is `'hidden'`
- **THEN** the system SHALL NOT prompt for permission and SHALL fall back to in-app toast

#### Scenario: Dismiss a notification by ID
- **WHEN** code calls `dismiss(id)` with a valid notification ID
- **THEN** the corresponding toast SHALL be removed from display immediately

#### Scenario: Persistent notification with duration 0
- **WHEN** code calls `notify({ title: 'Important', duration: 0 })`
- **THEN** the toast SHALL remain visible until explicitly dismissed by the user or programmatically

#### Scenario: Dismiss has no effect on system notifications
- **WHEN** code calls `dismiss(id)` for a notification that was delivered as a system notification
- **THEN** no in-app toast SHALL be removed and no error SHALL be thrown, because system notifications are fire-and-forget

### Requirement: Toast container component

The system SHALL provide a `ToastContainer.vue` component that renders all active in-app notifications, mounted once in `App.vue` and requiring no props. Toasts SHALL be grouped into the six position slots, styled according to level (colour and icon), animated on entry and exit, and dismissible via a close button. Each position slot SHALL cap visibility at 5 toasts, dismissing the oldest toast in that slot when the cap is exceeded.

#### Scenario: Toast renders with correct level styling
- **WHEN** a success-level toast is active
- **THEN** the toast SHALL display with success-appropriate styling (green color scheme)
- **AND** each level SHALL use its documented `color/icon` pair so the visual level is unambiguous
- **AND** toasts SHALL animate on entry and exit with `fade/slide` transitions that do not block the close button

#### Scenario: Close button dismisses toast
- **WHEN** user clicks the close button on a toast
- **THEN** the toast SHALL be removed from display immediately

#### Scenario: Maximum toast cap enforcement
- **WHEN** 6 toasts are queued for the same position
- **THEN** the oldest toast SHALL be automatically dismissed, leaving at most 5 visible

#### Scenario: Multiple positions render independently
- **WHEN** toasts are active at top-right and bottom-left positions simultaneously
- **THEN** both position groups SHALL render without interfering with each other

### Requirement: Notification composable singleton state

The `useNotification()` composable SHALL use a **shared global store** (module-level reactive state) so that all callers share the same toast queue and permission state. Multiple calls to `useNotification()` across components and composables SHALL return references to the same underlying state. The `ToastContainer.vue` component reads from the same shared queue.

#### Scenario: Multiple callers share state
- **WHEN** component A calls `useNotification().notify(...)` and component B reads toast state from `useNotification()`
- **THEN** both SHALL observe the same toast in the queue

#### Scenario: ToastContainer reflects all notifications
- **WHEN** any caller triggers a toast via `notify()`
- **THEN** the single `ToastContainer` instance SHALL display it regardless of which component triggered it

### Requirement: Permission request flow

The system SHALL request browser Notification permission only when `requestPermission()` is called explicitly, or when the first `channel: 'auto'` notification is triggered while permission is `'default'` and the page is visible (`document.visibilityState === 'visible'`). The system SHALL NOT request permission on page load, on composable initialization, or while the page is hidden; in the hidden case the `auto` channel SHALL fall back to an in-app toast without prompting.

#### Scenario: Permission requested on first auto notification
- **WHEN** the first notification with `channel: 'auto'` is triggered and permission is `'default'`
- **THEN** the system SHALL call `Notification.requestPermission()` and await the result before deciding delivery channel

#### Scenario: Permission not requested on initialization
- **WHEN** `useNotification()` is first called
- **THEN** no permission prompt SHALL appear; only `Notification.permission` is read passively

#### Scenario: Granted permission enables system notifications
- **WHEN** user grants notification permission
- **THEN** subsequent `channel: 'auto'` notifications SHALL use system delivery

#### Scenario: Denied permission uses in-app fallback
- **WHEN** user denies notification permission
- **THEN** subsequent `channel: 'auto'` notifications SHALL fall back to in-app toast; `channel: 'system'` notifications SHALL be silently dropped
