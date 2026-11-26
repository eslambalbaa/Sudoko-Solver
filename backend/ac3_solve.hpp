#pragma once
#include "solver.hpp"
#include <algorithm>
#include <queue>

inline AC3_result solver::solve_ac3(state initial)
{
    AC3_result result;

    // put initial domain
    std::array<std::array<std::vector<int>, COLS>, ROWS> domains;
    for (int r = 0; r < ROWS; ++r)
    {
        for (int c = 0; c < COLS; ++c)
        {
            if (initial.board[r][c] != 0)
                domains[r][c] = {initial.board[r][c]};
            else
                domains[r][c] = {1, 2, 3, 4, 5, 6, 7, 8, 9};
        }
    }

    result.trace.push_back({initial.board, domains});

    // fill the queue with all arcs
    std::queue<std::pair<cell, cell>> q;
    for (int r = 0; r < ROWS; ++r)
    {
        for (int c = 0; c < COLS; ++c)
        {
            for (cell xj : get_neighbors(r, c))
            {
                q.push({{r, c}, xj});
            }
        }
    }

    while (!q.empty())
    {
        auto [xi, xj] = q.front();
        q.pop();

        int removed = revise(domains, xi, xj);
        if (removed != 0)
        {
            if (domains[xi.r][xi.c].empty())
            {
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
