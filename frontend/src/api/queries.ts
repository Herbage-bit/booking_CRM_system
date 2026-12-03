/** TanStack Query 的讀取與寫入 hooks。寫入成功後讓預約相關的快取失效，日曆會自動重新抓。 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from './client'
import type { BatchResult, Booking, BookingLog, Client, Clinic, Employee, Purchase, SlotInput } from './types'

export const POSITION_THERAPIST = 2

export function useClinics() {
  return useQuery({
    queryKey: ['clinics', 'active'],
    queryFn: () => api<Clinic[]>('/clinics', { query: { active: true } }),
    staleTime: Infinity,
  })
}

export function useEmployees() {
  return useQuery({
    queryKey: ['employees'],
    queryFn: () => api<Employee[]>('/employees'),
    staleTime: 5 * 60_000,
  })
}

export interface BookingFilter {
  from: string
  to: string
  clinic_id?: number
  employee_id?: number
}

export function useBookings(filter: BookingFilter) {
  return useQuery({
    queryKey: ['bookings', filter],
    queryFn: () => api<Booking[]>('/bookings', { query: { ...filter } }),
    placeholderData: (previous) => previous,
  })
}

export function useBooking(bookingId: number | null) {
  return useQuery({
    queryKey: ['booking', bookingId],
    queryFn: () => api<Booking>(`/bookings/${bookingId}`),
    enabled: bookingId !== null,
  })
}

export function useBookingLogs(bookingId: number | null) {
  return useQuery({
    queryKey: ['booking-logs', bookingId],
    queryFn: () => api<BookingLog[]>(`/bookings/${bookingId}/logs`),
    enabled: bookingId !== null,
  })
}

export function useClientSearch(q: string) {
  return useQuery({
    queryKey: ['clients', q],
    queryFn: () => api<Client[]>('/clients', { query: { q, limit: 20 } }),
    placeholderData: (previous) => previous,
  })
}

export function useClientPurchases(clientId: number | null, usable = false) {
  return useQuery({
    queryKey: ['purchases', clientId, usable],
    queryFn: () => api<Purchase[]>(`/clients/${clientId}/purchases`, { query: { usable } }),
    enabled: clientId !== null,
  })
}

function useInvalidateBookings() {
  const queryClient = useQueryClient()
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ['bookings'] }),
      queryClient.invalidateQueries({ queryKey: ['booking'] }),
      queryClient.invalidateQueries({ queryKey: ['booking-logs'] }),
      queryClient.invalidateQueries({ queryKey: ['purchases'] }),
    ])
}

export function useCreateBooking() {
  const invalidate = useInvalidateBookings()
  return useMutation({
    mutationFn: (body: SlotInput) => api<{ booking_id: number }>('/bookings', { method: 'POST', body }),
    onSuccess: invalidate,
  })
}

export function useCreateBookingBatch() {
  const invalidate = useInvalidateBookings()
  return useMutation({
    mutationFn: (items: SlotInput[]) => api<BatchResult>('/bookings/batch', { method: 'POST', body: { items } }),
    onSuccess: invalidate,
  })
}

export function useBookClient(bookingId: number) {
  const invalidate = useInvalidateBookings()
  return useMutation({
    mutationFn: (body: { client_id: number; purchased_id: number }) =>
      api<Booking>(`/bookings/${bookingId}/book`, { method: 'POST', body }),
    onSuccess: invalidate,
  })
}

export function useReschedule(bookingId: number) {
  const invalidate = useInvalidateBookings()
  return useMutation({
    mutationFn: (body: SlotInput & { reason?: string }) =>
      api<Booking>(`/bookings/${bookingId}/reschedule`, { method: 'POST', body }),
    onSuccess: invalidate,
  })
}

export function useChangePurchase(bookingId: number) {
  const invalidate = useInvalidateBookings()
  return useMutation({
    mutationFn: (body: { purchased_id: number; reason?: string }) =>
      api<Booking>(`/bookings/${bookingId}/change-purchase`, { method: 'POST', body }),
    onSuccess: invalidate,
  })
}

export interface ChangeStatusInput {
  status: 'completed' | 'no_show' | 'canceled'
  canceled_by?: 'client' | 'employee'
  reason?: string
}

export function useChangeStatus(bookingId: number) {
  const invalidate = useInvalidateBookings()
  return useMutation({
    mutationFn: (body: ChangeStatusInput) =>
      api<{ booking: Booking; new_booking_id: number | null }>(`/bookings/${bookingId}/status`, {
        method: 'POST',
        body,
      }),
    onSuccess: invalidate,
  })
}
