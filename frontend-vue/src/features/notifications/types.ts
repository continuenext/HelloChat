export interface NotificationItem {
  id: string
  type: string
  title: string
  content: string
  payload?: string
  read: boolean
  createdAt?: string
}
