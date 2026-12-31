import { axiosClient } from "~/services/http/HttpClient"
import { User } from "~/models/User"
import { zodParse } from "~/types/Zod"

export type CreateUserRequest = {
  readonly email: string
  readonly password: string
  readonly firstName: string
  readonly lastName: string
}

export const createUser = async (request: CreateUserRequest): Promise<User> => {
  const response = await axiosClient.post("/users", request)
  return zodParse(User, response.data)
}

export const requestPasswordReset = async (email: string): Promise<void> => {
  await axiosClient.put("/users/forgot-password", { email })
}

export const resetPassword = async (userId: string, token: string, password: string): Promise<void> => {
  await axiosClient.put(`/users/id/${encodeURIComponent(userId)}/reset-password`, { token, password })
}
