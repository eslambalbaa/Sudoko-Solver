#pragma once
#include "solver.hpp"
#include <algorithm>
#include <cstddef>
#include <queue>

inline AC3_result solver::solve_sudoko(state initial)
{
    AC3_result result;
    if (!initial.is_valid())
    {
        result.consistent = false;
        return result;
    }

    result.consistent = backtrack_ac3(initial, result);
    result.fully_solved = result.consistent and (count_zeros(initial) == 0);
    return result;
}

inline bool solver::backtrack_ac3(state &current, AC3_result &full_result,
                                  std::array<std::array<std::vector<int>, COLS>, ROWS> current_domains,
                                  cell guessed_cell)
{
    AC3_result ac3_res = solve_ac3(current, std::move(current_domains), guessed_cell);
    int start_idx = full_result.trace.empty() ? 0 : 1;
    full_result.trace.insert(full_result.trace.end(), ac3_res.trace.begin() + start_idx, ac3_res.trace.end());

    if (!ac3_res.consistent)
        return false;

    state reduced_board{};
    reduced_board.board = ac3_res.trace.back().board;
    const auto &domains = ac3_res.trace.back().domains;

    if (ac3_res.fully_solved)
    {
        current = reduced_board;
        return true;
    }

    // MRV for finding the solution quickly
    int best_r = -1, best_c = -1;
    int min_domain = DOMAIN_SIZE + 1;

    for (int r = 0; r < ROWS; ++r)
    {
        for (int c = 0; c < COLS; ++c)
        {
            if (reduced_board.board[r][c] == 0 and domains[r][c].size() < size_t(min_domain))
            {
                min_domain = domains[r][c].size();
                best_r = r;
                best_c = c;
            }
        }
    }

    if (best_r == -1)
        return false;

    for (auto &element : domains[best_r][best_c])
    {
        state next_board = reduced_board;
        next_board.board[best_r][best_c] = element;

        auto next_domains = domains;
        next_domains[best_r][best_c] = {element};
        full_result.trace.push_back({next_board.board, next_domains, {best_r, best_c}, {-1, -1}, 0, true});

        if (backtrack_ac3(next_board, full_result, next_domains, {best_r, best_c}))
        {
            current = next_board;
            return true;
        }
    }

    return false;
}

inline AC3_result solver::solve_ac3(state initial, std::array<std::array<std::vector<int>, COLS>, ROWS> domains,
                                    cell guessed_cell)
{
    AC3_result result;
    std::queue<std::pair<cell, cell>> q;

    if (guessed_cell.r == -1)
    {
        // put initial domain
        for (int r = 0; r < ROWS; ++r)
        {
            for (int c = 0; c < COLS; ++c)
            {
                if (initial.board[r][c] != 0)
                    domains[r][c] = {initial.board[r][c]};
                else
                    domains[r][c] = {1, 2, 3, 4, 5, 6, 7, 8, 9};
                // fill the queue with all arcs
                for (cell xj : get_neighbors(r, c))
                {
                    q.push({{r, c}, xj});
                }
            }
        }
    }
    else
    {
        for (cell xk : get_neighbors(guessed_cell.r, guessed_cell.c))
            q.push({xk, guessed_cell});
    }

    result.trace.push_back({initial.board, domains});

    while (!q.empty())
    {
        auto [xi, xj] = q.front();
        q.pop();

        int removed = revise(domains, xi, xj);
        if (removed != 0)
        {
            if (domains[xi.r][xi.c].empty())
            {
                initial.board[xi.r][xi.c] = 0;
                result.consistent = false;
                result.trace.push_back({initial.board, domains, xi, xj, removed, false});
                return result;
            }

            bool became_singleton = false;
            if (domains[xi.r][xi.c].size() == 1 and initial.board[xi.r][xi.c] == 0)
            {
                initial.board[xi.r][xi.c] = domains[xi.r][xi.c][0];
                became_singleton = true;
            }

            result.trace.push_back({initial.board, domains, xi, xj, removed, became_singleton});

            for (cell xk : get_neighbors(xi.r, xi.c))
            {
                if (xk != xj)
                    q.push({xk, xi});
            }
        }
    }

    result.fully_solved = (count_zeros(initial) == 0);
    return result;
}

constexpr int solver::revise(std::array<std::array<std::vector<int>, COLS>, ROWS> &domains, cell xi, cell xj)
{
    auto &dom_i = domains[xi.r][xi.c];
    const auto &dom_j = domains[xj.r][xj.c];

    for (size_t i = 0; i < dom_i.size(); ++i)
    {
        int x = dom_i[i];

        // check if there exists a value in Dj that makes that element in Di
        // survive
        bool has_support = std::any_of(dom_j.begin(), dom_j.end(), [&](int y) { return y != x; });

        if (!has_support)
        {
            dom_i.erase(dom_i.begin() + i);
            return x;
        }
    }

    return 0;
}

constexpr std::array<cell, 20> solver::get_neighbors(int r, int c)
{
    std::array<cell, 20> neighbors{};
    int idx = 0;

    for (int i = 0; i < DOMAIN_SIZE; ++i)
    {
        if (i != c)
            neighbors[idx++] = {r, i}; // same row
        if (i != r)
            neighbors[idx++] = {i, c}; // same col
    }

    // go to the begining of the box and move down and right
    int box_r = (r / 3) * 3;
    int box_c = (c / 3) * 3;
    for (int dr = 0; dr < 3; ++dr)
    {
        for (int dc = 0; dc < 3; ++dc)
        {
            int nr = box_r + dr, nc = box_c + dc;
            if (nr != r && nc != c)
                neighbors[idx++] = {nr, nc};
        }
    }
    return neighbors;
}
